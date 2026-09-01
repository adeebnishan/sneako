const Wishlist = require('../../models/wishlistModel');
const Product = require('../../models/productModel');

// Helper to safely get user ID across Passport and custom sessions
const getUserId = (req) => {
  if (req.user && req.user._id) return req.user._id;
  if (req.session && req.session.user) {
    return req.session.user._id || req.session.user;
  }
  return null;
};

// 1. GET Wishlist Page
exports.getWishlist = async (req, res) => {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return res.redirect('/login');
    }

    const wishlist = await Wishlist.findOne({ userId }).populate('products.productId');

    res.render('user/wishlist', {
      user: req.user || (req.session ? req.session.user : null),
      items: wishlist ? wishlist.products : []
    });
  } catch (error) {
    console.error('Error in getWishlist:', error);
    res.status(500).send('Server Error loading wishlist');
  }
};

// 2. Add to Wishlist (from Shop/Product page)
exports.addToWishlist = async (req, res) => {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return res.status(401).json({ success: false, message: 'Please log in first' });
    }

    const { productId } = req.body;
    if (!productId) {
      return res.status(400).json({ success: false, message: 'Product ID is required' });
    }

    let wishlist = await Wishlist.findOne({ userId });

    if (!wishlist) {
      wishlist = new Wishlist({ userId, products: [{ productId }] });
    } else {
      const exists = wishlist.products.some(
        (item) => item.productId && item.productId.toString() === productId.toString()
      );

      if (exists) {
        return res.status(400).json({ success: false, message: 'Item is already in wishlist' });
      }

      wishlist.products.push({ productId });
    }

    await wishlist.save();
    return res.json({ success: true, message: 'Added to wishlist!' });
  } catch (error) {
    console.error('Error in addToWishlist:', error);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// 3. Remove Single Item
exports.removeItem = async (req, res) => {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return res.status(401).json({ success: false, message: 'Please log in' });
    }

    const { productId } = req.body;

    await Wishlist.findOneAndUpdate(
      { userId },
      { $pull: { products: { productId } } }
    );

    return res.json({ success: true, message: 'Item removed from wishlist' });
  } catch (error) {
    console.error('Error in removeItem:', error);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// 4. Clear All Items
exports.clearAll = async (req, res) => {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return res.status(401).json({ success: false, message: 'Please log in' });
    }

    await Wishlist.findOneAndUpdate(
      { userId },
      { $set: { products: [] } }
    );

    return res.json({ success: true, message: 'Wishlist cleared' });
  } catch (error) {
    console.error('Error in clearAll:', error);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};