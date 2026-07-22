import express from "express";
import { requireSignin, isAdmin } from "../middlewares/auth.js";
import {
  createOrder,
  getUserOrders,
  getOrderById,
  getAllOrders,
  updateOrderStatus,
  updatePaymentStatus,
  updateShippingStatus,
  cancelOrder,
} from "../controllers/order.js";

const router = express.Router();

// User routes
router.post("/order/create", requireSignin, createOrder);
router.get("/orders", requireSignin, getUserOrders);
router.get("/order/:id", requireSignin, getOrderById);
router.put("/order/cancel/:id", requireSignin, cancelOrder);
router.put("/order/payment/:id", requireSignin, updatePaymentStatus);
router.put("/order/shipping/:id", requireSignin, updateShippingStatus);

// Admin routes
router.get("/admin/orders", requireSignin, isAdmin, getAllOrders);
router.put("/admin/order/status/:id", requireSignin, isAdmin, updateOrderStatus);

export default router;