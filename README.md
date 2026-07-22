# Shopping Cart Backend

A RESTful backend API for an E-Commerce application built using **Node.js**, **Express.js**, and **MongoDB**.

## Features

- User & Admin Authentication (JWT)
- Product Management
- Category Management
- Wishlist
- Orders
- Product Reviews
- Search & Filtering
- Password Reset
- Payment Integration (Braintree/Razorpay Ready)

## Tech Stack

- Node.js
- Express.js
- MongoDB
- Mongoose
- JWT
- Express Formidable
- Bcrypt
- Morgan
- CORS

## Installation

```bash
git clone <repository-url>
cd ShoppingCart_BE
npm install
npm run dev
```

## Environment Variables

Create a `.env` file:

```env
PORT=8000
MONGO_URI=your_mongodb_uri
JWT_SECRET=your_jwt_secret
CLIENT_URL=http://localhost:5173
SENDGRID_API_KEY=your_sendgrid_key
FROM_EMAIL=your_email
ADMIN_EMAIL=admin@example.com
RAZORPAY_KEY_ID=your_key
RAZORPAY_KEY_SECRET=your_secret
```

## API Base URL

```
http://localhost:8000/api
```

## Deployment

- Backend: Render
- Database: MongoDB Atlas

## Author

**Your Name**
