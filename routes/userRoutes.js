const express = require('express');
const User = require('../models/User');
const { protect, requirePermission } = require('../middleware/auth');

const router = express.Router();

router.use(protect);
router.use(requirePermission('users_manage'));

// GET /api/users
router.get('/', async (req, res) => {
  try {
    const users = await User.find().select('-password').sort({ createdAt: -1 });
    res.json(users);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// POST /api/users
router.post('/', async (req, res) => {
  try {
    const {
      name,
      email,
      password,
      phone,
      role = 'seller',
      discountLimitType = 'flat',
      discountLimit = 500,
      permissions,
      isActive = true,
    } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({ message: 'Name, email, and password are required' });
    }

    const exists = await User.findOne({ email: email.toLowerCase().trim() });
    if (exists) {
      return res.status(400).json({ message: 'A user with this email already exists' });
    }

    const defaultPerms = User.getDefaultPermissions(role);
    const finalPerms = permissions ? { ...defaultPerms, ...permissions } : defaultPerms;

    const user = await User.create({
      name,
      email,
      password,
      phone,
      role,
      isActive,
      discountLimitType,
      discountLimit: Number(discountLimit) || 0,
      permissions: finalPerms,
    });

    const userObj = user.toObject();
    delete userObj.password;
    res.status(201).json(userObj);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// PUT /api/users/:id
router.put('/:id', async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const {
      name,
      email,
      password,
      phone,
      role,
      isActive,
      discountLimitType,
      discountLimit,
      permissions,
    } = req.body;

    if (name !== undefined) user.name = name;
    if (email !== undefined) user.email = email.toLowerCase().trim();
    if (phone !== undefined) user.phone = phone;
    if (role !== undefined) user.role = role;
    if (isActive !== undefined) user.isActive = isActive;
    if (discountLimitType !== undefined) user.discountLimitType = discountLimitType;
    if (discountLimit !== undefined) user.discountLimit = Number(discountLimit);
    if (permissions !== undefined) {
      user.permissions = { ...user.permissions.toObject(), ...permissions };
    }
    if (password && password.trim().length >= 6) {
      user.password = password.trim();
    }

    await user.save();
    const updated = user.toObject();
    delete updated.password;
    res.json(updated);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// PATCH /api/users/:id/toggle-status
router.patch('/:id/toggle-status', async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    if (user._id.toString() === req.user._id.toString()) {
      return res.status(400).json({ message: 'You cannot deactivate your own account' });
    }
    user.isActive = !user.isActive;
    await user.save();
    const updated = user.toObject();
    delete updated.password;
    res.json(updated);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// DELETE /api/users/:id
router.delete('/:id', async (req, res) => {
  try {
    if (req.params.id === req.user._id.toString()) {
      return res.status(400).json({ message: 'You cannot delete your own account' });
    }
    const user = await User.findByIdAndDelete(req.params.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    res.json({ message: 'User deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;
