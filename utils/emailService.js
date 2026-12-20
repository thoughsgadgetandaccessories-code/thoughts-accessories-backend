const nodemailer = require('nodemailer');
const EmailSettings = require('../models/EmailSettings');

const WARRANTY_POLICY_HTML = `
  <div style="margin-top:24px;padding:16px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:6px;font-size:12px;color:#334155;line-height:1.6;">
    <div style="font-weight:700;color:#0F172A;font-size:13px;margin-bottom:6px;">Warranty &amp; Customer Service Policy</div>
    <div style="font-style:italic;color:#0F766E;margin-bottom:8px;">Your satisfaction is our priority!</div>
    <ol style="margin:0;padding-left:18px;">
      <li>Warranty coverage will be provided according to the specified warranty period for each product.</li>
      <li>The original purchase receipt (Money Receipt / Invoice) must be presented to claim warranty service.</li>
      <li>Warranty applies strictly to manufacturing defects only.</li>
      <li>Damage caused by physical breakage, liquid/water ingress, misuse, or unauthorized repair is not covered under warranty.</li>
      <li>Under applicable warranty terms, the product will be repaired or replaced.</li>
      <li>Returns and refunds are governed by our Return &amp; Refund Policy.</li>
      <li>All products will undergo technical inspection before a warranty claim is approved.</li>
    </ol>
    <div style="margin-top:8px;font-weight:600;color:#1D4ED8;">Thank you sincerely for shopping with Thoughts Accessories!</div>
  </div>
`;

async function getTransporter() {
  const settings = await EmailSettings.findOne();
  if (!settings || !settings.enabled) {
    throw new Error('Email sending is not enabled. Admin must configure & enable Email Settings.');
  }
  if (!settings.smtpUser || !settings.smtpPass || !settings.senderEmail) {
    throw new Error('Incomplete SMTP credentials in Admin Email Settings.');
  }

  const transporter = nodemailer.createTransport({
    host: settings.smtpHost || 'smtp.gmail.com',
    port: Number(settings.smtpPort) || 587,
    secure: Boolean(settings.smtpSecure),
    auth: {
      user: settings.smtpUser,
      pass: settings.smtpPass,
    },
  });

  return { transporter, settings };
}

function buildInvoiceHtml(sale) {
  const itemRows = sale.items
    .map(
      (item, idx) => `
      <tr>
        <td style="padding:10px 8px;border-bottom:1px solid #E2E8F0;">${idx + 1}</td>
        <td style="padding:10px 8px;border-bottom:1px solid #E2E8F0;">
          <div style="font-weight:600;color:#0F172A;">${item.name}</div>
          <div style="font-size:11px;color:#64748B;">SKU: ${item.sku}${item.imeiOrSerial ? ` | IMEI/SN: ${item.imeiOrSerial}` : ''}</div>
        </td>
        <td style="padding:10px 8px;border-bottom:1px solid #E2E8F0;text-align:center;">${item.warrantyMonths > 0 ? `${item.warrantyMonths} mo` : 'No Warranty'}</td>
        <td style="padding:10px 8px;border-bottom:1px solid #E2E8F0;text-align:center;">${item.quantity}</td>
        <td style="padding:10px 8px;border-bottom:1px solid #E2E8F0;text-align:right;">৳${Number(item.sellingPrice).toLocaleString()}</td>
        <td style="padding:10px 8px;border-bottom:1px solid #E2E8F0;text-align:right;font-weight:600;">৳${Number(item.total).toLocaleString()}</td>
      </tr>
    `
    )
    .join('');

  const advanceHtml =
    sale.advancePaid > 0
      ? `
        <div>Advance Paid (${sale.preOrderNumber || 'Pre-Order'}): <strong style="color:#0F766E;">-৳${Number(sale.advancePaid).toLocaleString()}</strong></div>
        <div style="font-size:16px;color:#1D4ED8;margin-top:6px;">Net Payable (Due): <strong>৳${Number(sale.netPayable).toLocaleString()}</strong></div>
      `
      : '';

  return `
    <div style="font-family:'Inter',Arial,sans-serif;max-width:720px;margin:0 auto;padding:24px;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:8px;color:#0F172A;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #1D4ED8;padding-bottom:16px;margin-bottom:20px;">
        <div>
          <h1 style="margin:0;font-size:22px;color:#1D4ED8;">Thoughts Accessories</h1>
          <p style="margin:4px 0 0;font-size:12px;color:#475569;">Mobile Accessories &amp; Gadget Store</p>
        </div>
        <div style="text-align:right;">
          <div style="font-size:16px;font-weight:700;color:#0F172A;">INVOICE</div>
          <div style="font-family:monospace;font-size:13px;color:#1D4ED8;font-weight:600;">${sale.invoiceNumber}</div>
          <div style="font-size:12px;color:#64748B;">Date: ${new Date(sale.createdAt).toLocaleString()}</div>
        </div>
      </div>

      <div style="margin-bottom:20px;padding:12px;background:#F1F5F9;border-radius:6px;font-size:13px;">
        <div><strong>Billed To:</strong> ${sale.customer.name}</div>
        <div><strong>Phone:</strong> ${sale.customer.phone}${sale.customer.email ? ` | <strong>Email:</strong> ${sale.customer.email}` : ''}</div>
        ${sale.customer.address ? `<div><strong>Address:</strong> ${sale.customer.address}</div>` : ''}
        <div><strong>Served By:</strong> ${sale.sellerName} | <strong>Payment:</strong> ${sale.paymentMethod}</div>
      </div>

      <table style="width:100%;border-collapse:collapse;font-size:13px;">
        <thead>
          <tr style="background:#F8FAFC;border-bottom:2px solid #CBD5E1;text-align:left;">
            <th style="padding:10px 8px;">#</th>
            <th style="padding:10px 8px;">Item</th>
            <th style="padding:10px 8px;text-align:center;">Warranty</th>
            <th style="padding:10px 8px;text-align:center;">Qty</th>
            <th style="padding:10px 8px;text-align:right;">Price</th>
            <th style="padding:10px 8px;text-align:right;">Total</th>
          </tr>
        </thead>
        <tbody>
          ${itemRows}
        </tbody>
      </table>

      <div style="margin-top:16px;text-align:right;font-size:13px;">
        <div>Subtotal: <strong>৳${Number(sale.subtotal).toLocaleString()}</strong></div>
        <div>Discount: <strong>-৳${Number(sale.discountAmount).toLocaleString()}</strong></div>
        <div style="font-size:15px;color:#0F172A;margin-top:4px;">Grand Total: <strong>৳${Number(sale.grandTotal).toLocaleString()}</strong></div>
        ${advanceHtml}
      </div>

      ${WARRANTY_POLICY_HTML}
    </div>
  `;
}

async function sendInvoiceEmail(sale, targetEmail) {
  const recipient = targetEmail || sale.customer?.email;
  if (!recipient) {
    throw new Error('Customer email address is required to send invoice.');
  }

  const { transporter, settings } = await getTransporter();
  const html = buildInvoiceHtml(sale);

  const info = await transporter.sendMail({
    from: `"${settings.senderName || 'Thoughts Accessories'}" <${settings.senderEmail}>`,
    to: recipient,
    subject: `Invoice ${sale.invoiceNumber} — Thoughts Accessories`,
    html,
  });

  return info;
}

async function sendTestEmail(toEmail) {
  const { transporter, settings } = await getTransporter();
  const info = await transporter.sendMail({
    from: `"${settings.senderName || 'Thoughts Accessories'}" <${settings.senderEmail}>`,
    to: toEmail,
    subject: 'Thoughts Accessories — SMTP Test Email',
    html: `<div style="font-family:Arial,sans-serif;padding:20px;border:1px solid #E2E8F0;border-radius:8px;">
      <h2 style="color:#1D4ED8;margin-top:0;">Thoughts Accessories</h2>
      <p>Your Admin SMTP email configuration is working properly. Customer invoices will be sent from <strong>${settings.senderEmail}</strong>.</p>
    </div>`,
  });
  return info;
}

module.exports = { sendInvoiceEmail, sendTestEmail };
