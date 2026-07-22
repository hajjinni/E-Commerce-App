import sgMail from "@sendgrid/mail";

const getSendGridApiKey = () =>
  process.env.SENDGRID_API_KEY || process.env.SENDGRID_KEY;

const getFromEmail = () => process.env.FROM_EMAIL || process.env.EMAIL_FROM;

const getAdminEmail = () =>
  process.env.ADMIN_EMAIL || process.env.FROM_EMAIL || process.env.EMAIL_FROM;

const formatCurrency = (value) =>
  Number(value || 0).toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
  });

const buildOrderItemsHtml = (orderItems = []) =>
  orderItems
    .map((item) => {
      const productName = item?.product?.name || "Product";
      const quantity = Number(item?.quantity || 0);
      const price = formatCurrency(item?.price || 0);
      return `<li>${productName} x ${quantity} - ${price}</li>`;
    })
    .join("");

export const isEmailConfigured = () =>
  Boolean(getSendGridApiKey() && getFromEmail());

export const sendEmail = async (message) => {
  const apiKey = getSendGridApiKey();

  if (!apiKey || !getFromEmail()) {
    console.log("SendGrid mail skipped: missing email configuration");
    return;
  }

  sgMail.setApiKey(apiKey);
  await sgMail.send({
    from: getFromEmail(),
    ...message,
  });
};

export const sendPasswordResetEmail = async ({ email, name, resetUrl }) => {
  await sendEmail({
    to: email,
    subject: "Reset your password",
    html: `
      <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #222;">
        <h2>Password reset request</h2>
        <p>Hi ${name || "there"},</p>
        <p>We received a request to reset your password.</p>
        <p>
          <a href="${resetUrl}" style="display: inline-block; padding: 10px 18px; background: #1d62f0; color: #fff; text-decoration: none; border-radius: 6px;">
            Reset Password
          </a>
        </p>
        <p>If the button does not work, use this link:</p>
        <p>${resetUrl}</p>
        <p>This link will expire in 1 hour.</p>
      </div>
    `,
  });
};

export const sendOrderConfirmationEmails = async (order) => {
  if (!order?.buyer?.email) return;

  const orderDate = new Date(order.createdAt || Date.now()).toLocaleString("en-IN");
  const itemsHtml = buildOrderItemsHtml(order.orderItems);
  const totalAmount = formatCurrency(order.totalAmount);
  const buyerName = order?.buyer?.name || "Customer";
  const adminEmail = getAdminEmail();

  const buyerHtml = `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #222;">
      <h2>Order confirmed</h2>
      <p>Hi ${buyerName},</p>
      <p>Your order <strong>#${order._id}</strong> has been confirmed.</p>
      <p>Status: <strong>${order.status}</strong></p>
      <p>Placed on: ${orderDate}</p>
      <ul>${itemsHtml}</ul>
      <p>Total: <strong>${totalAmount}</strong></p>
    </div>
  `;

  const adminHtml = `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #222;">
      <h2>New order received</h2>
      <p>Order <strong>#${order._id}</strong> was completed by ${buyerName} (${order.buyer.email}).</p>
      <p>Status: <strong>${order.status}</strong></p>
      <p>Placed on: ${orderDate}</p>
      <ul>${itemsHtml}</ul>
      <p>Total: <strong>${totalAmount}</strong></p>
    </div>
  `;

  const messages = [
    sendEmail({
      to: order.buyer.email,
      subject: `Order confirmed: ${order._id}`,
      html: buyerHtml,
    }),
  ];

  if (adminEmail) {
    messages.push(
      sendEmail({
        to: adminEmail,
        subject: `New order received: ${order._id}`,
        html: adminHtml,
      })
    );
  }

  await Promise.all(messages);
};