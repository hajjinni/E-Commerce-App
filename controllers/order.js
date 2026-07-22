import Order from "../models/order.js";
import Product from "../models/product.js";
import User from "../models/user.js";
import crypto from "crypto";
import { sendOrderConfirmationEmails } from "../utils/email.js";

const generateTrackingNumber = () =>
  String(Math.floor(10000 + Math.random() * 90000));

export const createOrder = async (req, res) => {
  try {
    const {
      orderItems,
      shippingAddress,
      billingAddress,
      paymentMethod,
      shippingCost = 0,
      tax = 0,
      discount = 0,
      notes,
    } = req.body;

    // Validate required fields
    if (!orderItems || orderItems.length === 0) {
      return res.status(400).json({ error: "No items in order" });
    }

    if (!shippingAddress) {
      return res.status(400).json({ error: "Shipping address is required" });
    }

    // Calculate total amount
    let totalAmount = 0;
    const validatedItems = [];

    // Validate products and quantities
    for (const item of orderItems) {
      const product = await Product.findById(item.product);
      if (!product) {
        return res
          .status(400)
          .json({ error: `Product ${item.product} not found` });
      }

      const availableStock =
        Math.max(0, product.quantity - (product.sold || 0));
      if (item.quantity > availableStock) {
        return res.status(400).json({
          error: `Insufficient stock for ${product.name}. Available: ${availableStock}`,
        });
      }

      totalAmount += item.price * item.quantity;
      validatedItems.push(item);
    }

    // Calculate final total
    const finalTotal = totalAmount + shippingCost + tax - discount;

    // Create order
    const order = new Order({
      orderItems: validatedItems,
      shippingAddress,
      billingAddress: billingAddress || shippingAddress,
      paymentMethod: paymentMethod || "razorpay",
      totalAmount: finalTotal,
      shippingCost,
      tax,
      discount,
      buyer: req.user._id,
      notes,
      payment: {
        status: "pending",
      },
      shipping: {
        trackingNumber: generateTrackingNumber(),
      },
    });

    await order.save();

    // Populate the order before returning
    await order.populate("orderItems.product buyer");

    res.json(order);
  } catch (err) {
    console.log(err);
    res.status(500).json({
      error: err.message || "Error creating order",
    });
  }
};

export const getUserOrders = async (req, res) => {
  try {
    const orders = await Order.find({ buyer: req.user._id })
      .populate("orderItems.product")
      .populate("buyer", "name email address")
      .sort({ createdAt: -1 });

    res.json(orders);
  } catch (err) {
    console.log(err);
    res.status(500).json({
      error: err.message || "Error fetching orders",
    });
  }
};

export const getOrderById = async (req, res) => {
  try {
    const { id } = req.params;

    const order = await Order.findById(id)
      .populate("orderItems.product")
      .populate("buyer", "name email address phone");

    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }

    // Check authorization - user can only view their own orders
    if (order.buyer._id.toString() !== req.user._id.toString()) {
      if (req.user.role !== 1) {
        // 1 is admin role
        return res.status(403).json({ error: "Unauthorized" });
      }
    }

    res.json(order);
  } catch (err) {
    console.log(err);
    res.status(500).json({
      error: err.message || "Error fetching order",
    });
  }
};

export const getAllOrders = async (req, res) => {
  try {
    const orders = await Order.find({})
      .populate("orderItems.product")
      .populate("buyer", "name email address")
      .sort({ createdAt: -1 });

    res.json(orders);
  } catch (err) {
    console.log(err);
    res.status(500).json({
      error: err.message || "Error fetching orders",
    });
  }
};

export const updateOrderStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const validStatuses = [
      "Not processed",
      "Processing",
      "Shipped",
      "Delivered",
      "Cancelled",
    ];

    if (!validStatuses.includes(status)) {
      return res.status(400).json({ error: "Invalid status" });
    }

    const order = await Order.findByIdAndUpdate(
      id,
      { status },
      { new: true }
    )
      .populate("orderItems.product")
      .populate("buyer", "name email address");

    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }

    res.json(order);
  } catch (err) {
    console.log(err);
    res.status(500).json({
      error: err.message || "Error updating order",
    });
  }
};

export const updatePaymentStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = req.body;

    if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
      return res.status(400).json({
        error: "Missing payment verification details",
      });
    }

    if (!process.env.RAZORPAY_KEY_SECRET) {
      return res.status(500).json({
        error: "Razorpay key secret is not configured on the server",
      });
    }

    console.log("Payment verification request:", {
      id,
      razorpayOrderId,
      razorpayPaymentId,
    });

    const expectedSignature = crypto
      .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
      .update(`${razorpayOrderId}|${razorpayPaymentId}`)
      .digest("hex");

    if (expectedSignature !== razorpaySignature) {
      console.log("Signature verification failed");
      return res.status(400).json({ error: "Payment signature verification failed" });
    }

    const existingOrder = await Order.findById(id);
    if (!existingOrder) {
      return res.status(404).json({ error: "Order not found" });
    }

    if (existingOrder.payment?.status === "completed") {
      const populatedOrder = await Order.findById(id)
        .populate("orderItems.product")
        .populate("buyer", "name email address");

      return res.json(populatedOrder);
    }

    const order = await Order.findByIdAndUpdate(
      id,
      {
        "payment.razorpayOrderId": razorpayOrderId,
        "payment.razorpayPaymentId": razorpayPaymentId,
        "payment.razorpaySignature": razorpaySignature,
        "payment.status": "completed",
        status: "Processing",
      },
      { new: true }
    )
      .populate("orderItems.product")
      .populate("buyer", "name email address");

    const bulkOps = order.orderItems
      .map((item) => {
        const productId = item?.product?._id || item?.product;
        if (!productId) return null;

        return {
          updateOne: {
            filter: { _id: productId },
            update: {
              $inc: {
                quantity: -Number(item.quantity || 0),
                sold: Number(item.quantity || 0),
              },
            },
          },
        };
      })
      .filter(Boolean);

    if (bulkOps.length) {
      await Product.bulkWrite(bulkOps);
    }

    try {
      await sendOrderConfirmationEmails(order);
    } catch (mailErr) {
      console.log("order confirmation email error:", mailErr);
    }

    res.json(order);
  } catch (err) {
    console.log("updatePaymentStatus error:", err);
    res.status(500).json({
      error: err.message || "Error updating payment",
    });
  }
};

export const updateShippingStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { trackingNumber, carrier, estimatedDelivery } = req.body;

    const updateData = {};
    if (trackingNumber) {
      updateData["shipping.trackingNumber"] = trackingNumber;
    }
    if (carrier) updateData["shipping.carrier"] = carrier;
    if (estimatedDelivery) updateData["shipping.estimatedDelivery"] = new Date(estimatedDelivery);

    const existingOrder = await Order.findById(id).select("shipping");
    if (!existingOrder) {
      return res.status(404).json({ error: "Order not found" });
    }

    if (!existingOrder?.shipping?.trackingNumber && !trackingNumber) {
      updateData["shipping.trackingNumber"] = generateTrackingNumber();
    }

    const order = await Order.findByIdAndUpdate(
      id,
      updateData,
      { new: true }
    )
      .populate("orderItems.product")
      .populate("buyer", "name email address");

    res.json(order);
  } catch (err) {
    console.log(err);
    res.status(500).json({
      error: err.message || "Error updating shipping",
    });
  }
};

export const cancelOrder = async (req, res) => {
  try {
    const { id } = req.params;

    const order = await Order.findById(id);

    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }

    // Check authorization
    if (order.buyer.toString() !== req.user._id.toString()) {
      if (req.user.role !== 1) {
        return res.status(403).json({ error: "Unauthorized" });
      }
    }

    // Can only cancel if not shipped or delivered
    if (["Shipped", "Delivered"].includes(order.status)) {
      return res
        .status(400)
        .json({ error: "Cannot cancel a shipped or delivered order" });
    }

    order.status = "Cancelled";
    await order.save();

    res.json(order);
  } catch (err) {
    console.log(err);
    res.status(500).json({
      error: err.message || "Error cancelling order",
    });
  }
};