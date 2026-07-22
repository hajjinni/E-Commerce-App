import Product from "../models/product.js";
import fs from "fs";
import slugify from "slugify";
import dotenv from "dotenv";
import Order from "../models/order.js";
import crypto from "crypto";
import https from "https";
import { sendEmail } from "../utils/email.js";

dotenv.config();

const getCartQuantity = (item) => Math.max(1, Number(item?.cartQuantity || 1));
const buildReceiptId = (userId) =>
  `rcpt_${String(userId).slice(-6)}_${Date.now().toString(36)}`;

const buildCartSummary = async (cart = []) => {
  const ids = cart.map((item) => item?._id).filter(Boolean);
  const products = await Product.find({ _id: { $in: ids } }).select(
    "_id name price quantity sold"
  );
  const productMap = new Map(products.map((product) => [String(product._id), product]));

  const items = cart.map((item) => {
    const product = productMap.get(String(item._id));
    const quantity = getCartQuantity(item);
    if (!product) {
      throw new Error("One or more products in the cart were not found");
    }

    const available = Math.max(
      0,
      Number(product.quantity || 0) - Number(product.sold || 0)
    );

    if (quantity > available) {
      throw new Error(`Only ${available} item(s) available for ${product.name}`);
    }

    return {
      product,
      quantity,
      subtotal: Number(product.price) * quantity,
    };
  });

  const total = items.reduce((sum, item) => sum + item.subtotal, 0);
  return { items, total };
};

const createRazorpayOrderRequest = ({ amount, receipt }) =>
  new Promise((resolve, reject) => {
    const payload = JSON.stringify({
      amount,
      currency: "INR",
      receipt,
    });

    const auth = Buffer.from(
      `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`
    ).toString("base64");

    const request = https.request(
      {
        hostname: "api.razorpay.com",
        path: "/v1/orders",
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(payload),
        },
      },
      (response) => {
        let body = "";
        response.on("data", (chunk) => {
          body += chunk;
        });
        response.on("end", () => {
          try {
            const parsed = JSON.parse(body);
            if (response.statusCode >= 400) {
              reject(new Error(parsed?.error?.description || "Razorpay order failed"));
              return;
            }
            resolve(parsed);
          } catch (err) {
            reject(err);
          }
        });
      }
    );

    request.on("error", reject);
    request.write(payload);
    request.end();
  });

export const create = async (req, res) => {
  try {
    // console.log(req.fields);
    // console.log(req.files);
    const { name, description, price, category, quantity, shipping } =
      req.fields;
    const { photo } = req.files;

    // validation
    switch (true) {
      case !name.trim():
        return res.json({ error: "Name is required" });
      case !description.trim():
        return res.json({ error: "Description is required" });
      case !price.trim():
        return res.json({ error: "Price is required" });
      case !category.trim():
        return res.json({ error: "Category is required" });
      case !quantity.trim():
        return res.json({ error: "Quantity is required" });
      case !shipping.trim():
        return res.json({ error: "Shipping is required" });
      case photo && photo.size > 1000000:
        return res.json({ error: "Image should be less than 1mb in size" });
    }

    // create product
    const product = new Product({ ...req.fields, slug: slugify(name) });

    if (photo) {
      product.photo.data = fs.readFileSync(photo.path);
      product.photo.contentType = photo.type;
    }

    await product.save();
    res.json(product);
  } catch (err) {
    console.log(err);
    return res.status(400).json(err.message);
  }
};
export const list = async (req, res) => {
  try {
    const products = await Product.find({})
      .populate("category")
      .select("-photo")
      .limit(12)
      .sort({ createdAt: -1 });

    res.json(products);
  } catch (err) {
    console.log(err);
  }
};

export const read = async (req, res) => {
  try {
    const product = await Product.findOne({ slug: req.params.slug })
      .select("-photo")
      .populate("category")
      .populate("reviews.reviewer", "name");

    res.json(product);
  } catch (err) {
    console.log(err);
  }
};

export const photo = async (req, res) => {
  try {
    const product = await Product.findById(req.params.productId).select(
      "photo"
    );
    if (product.photo.data) {
      res.set("Content-Type", product.photo.contentType);
      return res.send(product.photo.data);
    }
  } catch (err) {
    console.log(err);
  }
};

export const remove = async (req, res) => {
  try {
    const product = await Product.findByIdAndDelete(
      req.params.productId
    ).select("-photo");
    res.json(product);
  } catch (err) {
    console.log(err);
  }
};

export const update = async (req, res) => {
  try {
    // console.log(req.fields);
    // console.log(req.files);
    const { name, description, price, category, quantity, shipping } =
      req.fields;
    const { photo } = req.files;

    // validation
    switch (true) {
      case !name.trim():
        res.json({ error: "Name is required" });
      case !description.trim():
        res.json({ error: "Description is required" });
      case !price.trim():
        res.json({ error: "Price is required" });
      case !category.trim():
        res.json({ error: "Category is required" });
      case !quantity.trim():
        res.json({ error: "Quantity is required" });
      case !shipping.trim():
        res.json({ error: "Shipping is required" });
      case photo && photo.size > 1000000:
        res.json({ error: "Image should be less than 1mb in size" });
    }

// update product
    const product = await Product.findByIdAndUpdate(
      req.params.productId,
      {
        ...req.fields,
        slug: slugify(name),
      },
      { new: true }
    );

    if (photo) {
      product.photo.data = fs.readFileSync(photo.path);
      product.photo.contentType = photo.type;
    }

    await product.save();
    res.json(product);
  } catch (err) {
    console.log(err);
    return res.status(400).json(err.message);
  }
};

export const filteredProducts = async (req, res) => {
  try {
    const { checked, radio } = req.body;

    let args = {};
    if (checked.length > 0) args.category = checked;
    if (radio.length) args.price = { $gte: radio[0], $lte: radio[1] };
    console.log("args => ", args);

    const products = await Product.find(args);
    console.log("filtered products query => ", products.length);
    res.json(products);
  } catch (err) {
    console.log(err);
  }
};

export const productsCount = async (req, res) => {
  try {
    const total = await Product.find({}).estimatedDocumentCount();
    res.json(total);
  } catch (err) {
    console.log(err);
  }
};

export const listProducts = async (req, res) => {
  try {
    const perPage = 6;
    const page = req.params.page ? req.params.page : 1;

    const products = await Product.find({})
      .select("-photo")
      .skip((page - 1) * perPage)
      .limit(perPage)
      .sort({ createdAt: -1 });

    res.json(products);
  } catch (err) {
    console.log(err);
  }
};

export const productsSearch = async (req, res) => {
  try {
    const { keyword } = req.params;
    const results = await Product.find({
      $or: [
        { name: { $regex: keyword, $options: "i" } },
        { description: { $regex: keyword, $options: "i" } },
      ],
    }).select("-photo");

    res.json(results);
  } catch (err) {
    console.log(err);
  }
};

export const relatedProducts = async (req, res) => {
  try {
    const { productId, categoryId } = req.params;
    const related = await Product.find({
      category: categoryId,
      _id: { $ne: productId },
    })
      .select("-photo")
      .populate("category")
      .limit(3);

    res.json(related);
  } catch (err) {
    console.log(err);
  }
};

export const addReview = async (req, res) => {
  try {
    const { productId } = req.params;
    const { rating, comment } = req.body;
    const parsedRating = Number(rating);

    if (!parsedRating || parsedRating < 1 || parsedRating > 5) {
      return res.json({ error: "Please choose a rating between 1 and 5" });
    }

    if (!comment?.trim()) {
      return res.json({ error: "Review comment is required" });
    }

    const product = await Product.findById(productId);
    if (!product) {
      return res.status(404).json({ error: "Product not found" });
    }

    const deliveredOrderExists = await Order.exists({
      buyer: req.user._id,
      status: "Delivered",
      "payment.status": "completed",
      "orderItems.product": productId,
    });

    if (!deliveredOrderExists) {
      return res.status(403).json({
        error: "You can review this product only after a delivered purchase",
      });
    }

    const existingReview = product.reviews.find(
      (review) => review.reviewer.toString() === req.user._id.toString()
    );

    if (existingReview) {
      existingReview.rating = parsedRating;
      existingReview.comment = comment.trim();
      existingReview.name = req.user.name;
    } else {
      product.reviews.push({
        reviewer: req.user._id,
        name: req.user.name,
        rating: parsedRating,
        comment: comment.trim(),
      });
    }

    await product.save();

    const updatedProduct = await Product.findById(productId)
      .select("reviews")
      .populate("reviews.reviewer", "name");

    res.json({
      message: existingReview
        ? "Review updated successfully"
        : "Review submitted successfully",
      reviews: updatedProduct?.reviews || [],
    });
  } catch (err) {
    console.log(err);
    res.status(500).json({ error: "Unable to submit review" });
  }
};

export const getReviewEligibility = async (req, res) => {
  try {
    const { productId } = req.params;

    const product = await Product.findById(productId).select("reviews");
    if (!product) {
      return res.status(404).json({ error: "Product not found" });
    }

    const deliveredOrderExists = await Order.exists({
      buyer: req.user._id,
      status: "Delivered",
      "payment.status": "completed",
      "orderItems.product": productId,
    });

    const hasReviewed = product.reviews.some(
      (review) => review.reviewer.toString() === req.user._id.toString()
    );

    res.json({
      canReview: Boolean(deliveredOrderExists),
      hasReviewed,
      message: deliveredOrderExists
        ? hasReviewed
          ? "You can update your review for this delivered order."
          : "You can review this product because your order was delivered."
        : "You can submit feedback after this product is delivered.",
    });
  } catch (err) {
    console.log(err);
    res.status(500).json({ error: "Unable to check review eligibility" });
  }
};

export const getToken = async (req, res) => {
  try {
    res.status(410).json({
      error: "Braintree checkout has been replaced. Use Razorpay order creation instead.",
    });
  } catch (err) {
    console.log(err);
  }
};

export const createRazorpayOrder = async (req, res) => {
  try {
    if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
      return res.status(500).json({
        error: "Razorpay keys are not configured on the server",
      });
    }

    const { cart = [] } = req.body;
    const { total } = await buildCartSummary(cart);
    const order = await createRazorpayOrderRequest({
      amount: Math.round(total * 100),
      receipt: buildReceiptId(req.user._id),
    });

    res.json({
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      key: process.env.RAZORPAY_KEY_ID,
    });
  } catch (err) {
    console.log(err);
    res.status(500).json({ error: err.message || "Unable to start payment" });
  }
};

export const processPayment = async (req, res) => {
  try {
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      cart = [],
    } = req.body;

    if (
      !razorpay_order_id ||
      !razorpay_payment_id ||
      !razorpay_signature
    ) {
      return res.status(400).json({ error: "Missing payment verification fields" });
    }

    const expectedSignature = crypto
      .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex");

    if (expectedSignature !== razorpay_signature) {
      return res.status(400).json({ error: "Payment signature verification failed" });
    }

    const { items, total } = await buildCartSummary(cart);

    await new Order({
      orderItems: items.map((item) => ({
        product: item.product,
        quantity: item.quantity,
        price: item.price,
      })),
      totalAmount: total,
      buyer: req.user._id,
      payment: {
        razorpayOrderId: razorpay_order_id,
        razorpayPaymentId: razorpay_payment_id,
        razorpaySignature: razorpay_signature,
        status: "completed",
      },
      status: "Processing",
    }).save();

    await decrementQuantity(items);

    res.json({ ok: true });
  } catch (err) {
    console.log(err);
    res.status(500).json({ error: err.message || "Payment verification failed" });
  }
};

const decrementQuantity = async (items) => {
  try {
    const bulkOps = items.map((item) => {
      return {
        updateOne: {
          filter: { _id: item.product._id },
          update: {
            $inc: { quantity: -item.quantity, sold: +item.quantity },
          },
        },
      };
    });

    const updated = await Product.bulkWrite(bulkOps, {});
    console.log("blk updated", updated);
  } catch (err) {
    console.log(err);
  }
};

export const orderStatus = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { status } = req.body;
    const order = await Order.findByIdAndUpdate(
      orderId,
      { status },
      { new: true }
    ).populate("buyer", "email name");
    // send email

    // prepare email
    const emailData = {
      to: order.buyer.email,
      subject: "Order status",
      html: `
        <h1>Hi ${order.buyer.name}, Your order's status is: <span style="color:red;">${order.status}</span></h1>
        <p>Visit <a href="${process.env.CLIENT_URL}/dashboard/user/orders">your dashboard</a> for more details</p>
      `,
    };

    try {
      await sendEmail(emailData);
    } catch (err) {
      console.log(err);
    }

    res.json(order);
  } catch (err) {
    console.log(err);
  }
};