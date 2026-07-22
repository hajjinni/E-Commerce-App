import express from "express";

const router = express.Router();

// middlewares
import { requireSignin, isAdmin } from "../middlewares/auth.js";
// controllers
import {
  register,
  login,
  forgotPassword,
  resetPassword,
  secret,
  updateProfile,
  getOrders,
  allOrders,
  getWishlist,
  addToWishlist,
  removeFromWishlist,
} from "../controllers/auth.js";

router.post("/register", register);
router.post("/login", login);
router.post("/forgot-password", forgotPassword);
router.post("/reset-password/:token", resetPassword);
router.get("/auth-check", requireSignin, (req, res) => {
  res.json({ ok: true });
});
router.get("/admin-check", requireSignin, isAdmin, (req, res) => {
  res.json({ ok: true });
});

router.put("/profile", requireSignin, updateProfile);

// testing
router.get("/secret", requireSignin, isAdmin, secret);

// orders
router.get("/orders", requireSignin, getOrders);
router.get("/all-orders", requireSignin, isAdmin, allOrders);
router.get("/wishlist", requireSignin, getWishlist);
router.post("/wishlist/:productId", requireSignin, addToWishlist);
router.delete("/wishlist/:productId", requireSignin, removeFromWishlist);

export default router;