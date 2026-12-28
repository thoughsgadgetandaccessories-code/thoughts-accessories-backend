const express = require('express');
const EmailSettings = require('../models/EmailSettings');
const { protect, requirePermission } = require('../middleware/auth');
const { sendTestEmail } = require('../utils/emailService');

const router = express.Router();

router.use(protect);
router.use(requirePermission('email_settings'));

// GET /api/email-settings
router.get('/', async (req, res) => {
  try {
    let settings = await EmailSettings.findOne();
    if (!settings) {
      settings = await EmailSettings.create({ senderName: 'Thoughts Accessories' });
    }
    const obj = settings.toObject();
    obj.hasPassword = Boolean(obj.smtpPass);
    obj.smtpPass = obj.smtpPass ? '••••••••••••' : '';
    res.json(obj);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// PUT /api/email-settings
router.put('/', async (req, res) => {
  try {
    let settings = await EmailSettings.findOne();
    if (!settings) {
      settings = new EmailSettings();
    }

    const { senderName, senderEmail, smtpHost, smtpPort, smtpSecure, smtpUser, smtpPass, enabled } =
      req.body;

    if (senderName !== undefined) settings.senderName = senderName;
    if (senderEmail !== undefined) settings.senderEmail = senderEmail;
    if (smtpHost !== undefined) settings.smtpHost = smtpHost;
    if (smtpPort !== undefined) settings.smtpPort = Number(smtpPort);
    if (smtpSecure !== undefined) settings.smtpSecure = Boolean(smtpSecure);
    if (smtpUser !== undefined) settings.smtpUser = smtpUser;
    if (enabled !== undefined) settings.enabled = Boolean(enabled);
    if (smtpPass && !smtpPass.includes('••••')) {
      settings.smtpPass = smtpPass;
    }
    settings.updatedBy = req.user._id;

    await settings.save();
    const obj = settings.toObject();
    obj.hasPassword = Boolean(obj.smtpPass);
    obj.smtpPass = obj.smtpPass ? '••••••••••••' : '';
    res.json({ message: 'Email settings saved', settings: obj });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// POST /api/email-settings/test
router.post('/test', async (req, res) => {
  try {
    const { toEmail } = req.body;
    if (!toEmail) {
      return res.status(400).json({ message: 'Please provide a recipient email to test' });
    }
    await sendTestEmail(toEmail);
    res.json({ message: `Test email sent successfully to ${toEmail}` });
  } catch (error) {
    res.status(500).json({ message: `SMTP Error: ${error.message}` });
  }
});

module.exports = router;
