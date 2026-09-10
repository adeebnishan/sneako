const crypto = require('crypto');
const Razorpay = require('razorpay');
const Order = require('../../models/orderModel');
const Product = require('../../models/productModel');
let Cart;
try {
  Cart = require('../../models/cartModel');
} catch (e) {
  // Fallback if Cart model is named differently
}

// Initialize Razorpay Instance
const razorpayInstance = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET
});

// 1. GET Orders List (with Search, Status, Payment, Date Filter & Pagination)
exports.loadOrders = async (req, res) => {
  try {
    let page = parseInt(req.query.page) || 1;
    let limit = 8;
    let skip = (page - 1) * limit;

    const { search, status, paymentMethod, date } = req.query;

    let query = {};
    let urlParams = [];

    // Filter by Order Status
    if (status) {
      query.status = status;
      urlParams.push(`status=${encodeURIComponent(status)}`);
    }

    // Filter by Payment Method
    if (paymentMethod) {
      query.paymentMethod = paymentMethod;
      urlParams.push(`paymentMethod=${encodeURIComponent(paymentMethod)}`);
    }

    // Filter by Specific Date
    if (date) {
      const startDate = new Date(date);
      startDate.setHours(0, 0, 0, 0);

      const endDate = new Date(date);
      endDate.setHours(23, 59, 59, 999);

      query.createdAt = { $gte: startDate, $lte: endDate };
      urlParams.push(`date=${encodeURIComponent(date)}`);
    }

    // Search by customer name or payment method (CRASH-PROOF FIX)
    if (search && search.trim() !== '') {
      const trimmed = search.trim().replace('#', '');
      urlParams.push(`search=${encodeURIComponent(search.trim())}`);

      // Safely escape any weird characters so MongoDB never crashes
      const safeSearch = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

      query.$or = [
        { 'shippingAddress.fullName': { $regex: safeSearch, $options: 'i' } },
        { paymentMethod: { $regex: safeSearch, $options: 'i' } }
      ];
    }

    const filterQueryString = urlParams.length > 0 ? '&' + urlParams.join('&') : '';

    const totalOrders = await Order.countDocuments(query);
    const totalPages = Math.ceil(totalOrders / limit);

    if (page > totalPages && totalPages > 0) {
      page = totalPages;
      skip = (page - 1) * limit;
    }

    const orders = await Order.find(query)
      .populate('userId', 'fullName email phone')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();

    res.render('admin/orders', {
      orders,
      currentPage: page,
      totalPages,
      filterQueryString,
      currentFilters: {
        search: search || '',
        status: status || '',
        paymentMethod: paymentMethod || '',
        date: date || ''
      }
    });
  } catch (error) {
    console.error('Error loading admin orders:', error);
    res.status(500).send('Server Error loading orders list');
  }
};

// 2. GET Single Order Details (Admin View)
exports.loadOrderDetails = async (req, res) => {
  try {
    const orderId = req.params.id;
    const order = await Order.findById(orderId)
      .populate('userId', 'fullName email phone')
      .populate('items.productId')
      .lean();

    if (!order) {
      return res.status(404).redirect('/admin/orders');
    }

    res.render('admin/orderDetails', { order });
  } catch (error) {
    console.error('Error loading order details:', error);
    res.status(500).send('Server Error');
  }
};

// 3. POST / PATCH Update Order Status
exports.updateOrderStatus = async (req, res) => {
  try {
    const { orderId, status } = req.body;

    const validStatuses = ['Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled', 'Returned'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid order status value' });
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    // If changing from non-cancelled to Cancelled, restock the product items
    if (status === 'Cancelled' && order.status !== 'Cancelled') {
      for (const item of order.items) {
        await Product.findByIdAndUpdate(item.productId, {
          $inc: { stock: item.quantity }
        });
      }
    }

    order.status = status;
    if (status === 'Delivered') {
      order.paymentStatus = 'Paid';
    }
    await order.save();

    return res.json({ success: true, message: `Order marked as ${status}` });
  } catch (error) {
    console.error('Error updating order status:', error);
    return res.status(500).json({ success: false, message: 'Failed to update order status' });
  }
};

// 4. GET Export Orders as CSV
exports.exportOrdersCSV = async (req, res) => {
  try {
    const orders = await Order.find().populate('userId').sort({ createdAt: -1 }).lean();

    let csv = 'Order ID,Customer Name,Customer Email,Amount,Payment Method,Status,Date\n';

    orders.forEach((ord) => {
      const orderId = ord._id.toString().slice(-6).toUpperCase();
      const name = (ord.shippingAddress?.fullName || ord.userId?.fullName || 'Guest').replace(/,/g, '');
      const email = ord.userId?.email || 'N/A';
      const amount = ord.totalAmount || 0;
      const method = ord.paymentMethod || 'COD';
      const status = ord.status || 'Pending';
      const date = new Date(ord.createdAt || ord.orderDate).toISOString().split('T')[0];

      csv += `"#${orderId}","${name}","${email}",${amount},"${method}","${status}","${date}"\n`;
    });

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="orders_report.csv"');
    return res.status(200).end(csv);
  } catch (error) {
    console.error('Error exporting orders CSV:', error);
    res.status(500).send('Error generating CSV');
  }
};

// 5. POST Create Razorpay Order (Paise conversion)
exports.createRazorpayOrder = async (req, res) => {
  try {
    const { amount } = req.body;
    if (!amount || Number(amount) <= 0) {
      return res.status(400).json({ success: false, message: 'Invalid amount provided' });
    }

    const options = {
      amount: Math.round(Number(amount) * 100), // convert to paise
      currency: 'INR',
      receipt: `rcpt_${Date.now()}`
    };

    const rzpOrder = await razorpayInstance.orders.create(options);

    return res.status(200).json({
      success: true,
      orderId: rzpOrder.id,
      amount: rzpOrder.amount,
      keyId: process.env.RAZORPAY_KEY_ID
    });
  } catch (error) {
    console.error('Error creating Razorpay order:', error);
    return res.status(500).json({ success: false, message: 'Razorpay initialization failed' });
  }
};

// 6. POST Verify Payment Signature and Place Order
exports.verifyPayment = async (req, res) => {
  try {
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      shippingAddress,
      items,
      totalAmount
    } = req.body;

    // Verify HMAC SHA256 Signature
    const hmac = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET);
    hmac.update(`${razorpay_order_id}|${razorpay_payment_id}`);
    const generatedSignature = hmac.digest('hex');

    if (generatedSignature !== razorpay_signature) {
      return res.status(400).json({ success: false, message: 'Payment verification failed: Invalid signature' });
    }

    const userId = req.user ? req.user._id : (req.session?.user?._id || null);

    // Save order
    const newOrder = new Order({
      userId,
      items: items || [],
      totalAmount: Number(totalAmount),
      shippingAddress,
      paymentMethod: 'Razorpay',
      paymentStatus: 'Paid',
      status: 'Processing',
      razorpayOrderId: razorpay_order_id,
      razorpayPaymentId: razorpay_payment_id
    });

    await newOrder.save();

    // Decrement stock for ordered items
    if (items && Array.isArray(items)) {
      for (const item of items) {
        await Product.findByIdAndUpdate(item.productId, {
          $inc: { stock: -Number(item.quantity) }
        });
      }
    }

    // Clear cart if Cart model exists and user is identified
    if (Cart && userId) {
      await Cart.findOneAndUpdate({ userId }, { $set: { items: [] } });
    }

    return res.status(200).json({ success: true, orderId: newOrder._id });
  } catch (error) {
    console.error('Error verifying payment:', error);
    return res.status(500).json({ success: false, message: 'Payment processing error' });
  }
};