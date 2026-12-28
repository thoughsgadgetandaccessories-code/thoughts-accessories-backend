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

async function getBrevoConfig() {
  const settings = await EmailSettings.findOne();
  const apiKey = (process.env.BREVO_API_KEY || settings?.smtpPass || '').trim();
  const senderEmail = (process.env.BREVO_SENDER_EMAIL || settings?.senderEmail || '').trim();
  const senderName = (process.env.BREVO_SENDER_NAME || settings?.senderName || 'Thoughts Accessories').trim();
  const envConfigured = Boolean(process.env.BREVO_API_KEY && process.env.BREVO_SENDER_EMAIL);

  if (!envConfigured && settings && !settings.enabled) {
    throw new Error('Email sending is not enabled. Enable Email Settings or set BREVO_API_KEY & BREVO_SENDER_EMAIL in Render.');
  }
  if (!apiKey) {
    throw new Error('Missing Brevo API Key. Set BREVO_API_KEY in Render or paste it into Admin Email Settings -> SMTP Password.');
  }
  if (!senderEmail) {
    throw new Error('Missing verified Sender Email. Set BREVO_SENDER_EMAIL in Render or Admin Email Settings -> Sender Email.');
  }

  return { apiKey, senderEmail, senderName };
}

async function sendViaBrevo({ to, subject, html }) {
  const { apiKey, senderEmail, senderName } = await getBrevoConfig();

  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      'api-key': apiKey,
    },
    body: JSON.stringify({
      sender: { name: senderName, email: senderEmail },
      to: [{ email: to }],
      subject,
      htmlContent: html,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || `Brevo API failed with status ${res.status}`);
  }
  return data;
}

function buildInvoiceHtml(sale) {
  const itemRows = sale.items
    .map(
      (item, idx) => `
      <tr>
        <td style="padding:10px 8px;border-bottom:1px solid #E2E8F0;">${idx + 1}</td>
        <td style="padding:10px 8px;border-bottom:1px solid #E2E8F0;">
          <div style="font-weight:600;color:#0F172A;">${item.name}${item.deviceModel ? ` <span style="font-weight:500;color:#0F766E;">(${item.deviceModel})</span>` : ''}</div>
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
  const recipient = (targetEmail || sale.customer?.email || '').trim();
  if (!recipient) {
    throw new Error('Customer email address is required to send invoice.');
  }

  return sendViaBrevo({
    to: recipient,
    subject: `Invoice ${sale.invoiceNumber} — Thoughts Accessories`,
    html: buildInvoiceHtml(sale),
  });
}

async function sendTestEmail(toEmail) {
  const { senderEmail } = await getBrevoConfig();
  return sendViaBrevo({
    to: toEmail.trim(),
    subject: 'Thoughts Accessories — Brevo Email Test',
    html: `<div style="font-family:Arial,sans-serif;padding:20px;border:1px solid #E2E8F0;border-radius:8px;">
      <h2 style="color:#1D4ED8;margin-top:0;">Thoughts Accessories</h2>
      <p>Your Brevo HTTP API email configuration is working properly. Customer invoices will be sent from <strong>${senderEmail}</strong>.</p>
    </div>`,
  });
}

module.exports = { sendInvoiceEmail, sendTestEmail };
