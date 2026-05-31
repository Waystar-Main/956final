// netlify/functions/get-order.js
// Fetches Stripe checkout session details + sends confirmation emails via Resend
// Environment variables needed in Netlify dashboard:
//   STRIPE_SECRET_KEY   — your Stripe secret key (starts with sk_live_ or sk_test_)
//   RESEND_API_KEY      — from resend.com (free account)
//   ADMIN_EMAIL         — your email address (e.g. manny@956mars.com)
//   FROM_EMAIL          — verified sender on Resend (e.g. orders@956mars.com)

exports.handler = async (event) => {
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Content-Type": "application/json",
  };

  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 200, headers, body: "" };
  }

  const { session_id } = event.queryStringParameters || {};

  if (!session_id) {
    return {
      statusCode: 400,
      headers,
      body: JSON.stringify({ error: "Missing session_id" }),
    };
  }

  const STRIPE_SECRET_KEY = process.env.STRIPE_SECRET_KEY;
  const RESEND_API_KEY    = process.env.RESEND_API_KEY;
  const ADMIN_EMAIL       = process.env.ADMIN_EMAIL;
  const FROM_EMAIL        = process.env.FROM_EMAIL || "orders@956mars.com";

  try {
    // ── 1. Fetch Stripe session (with line items expanded) ──────────────────
    const stripeRes = await fetch(
      `https://api.stripe.com/v1/checkout/sessions/${session_id}?expand[]=line_items&expand[]=customer_details`,
      {
        headers: {
          Authorization: `Bearer ${STRIPE_SECRET_KEY}`,
        },
      }
    );

    if (!stripeRes.ok) {
      const err = await stripeRes.json();
      return {
        statusCode: 400,
        headers,
        body: JSON.stringify({ error: err.error?.message || "Stripe error" }),
      };
    }

    const session = await stripeRes.json();

    // ── 2. Extract order details ─────────────────────────────────────────────
    const customer      = session.customer_details || {};
    const shipping      = session.shipping_details || session.customer_details || {};
    const billing       = session.customer_details || {};
    const amountTotal   = ((session.amount_total || 0) / 100).toFixed(2);
    const currency      = (session.currency || "usd").toUpperCase();
    const customerEmail = customer.email || "";
    const customerName  = shipping.name || customer.name || "Customer";
    const orderId       = session.id;
    const orderShort    = orderId.replace("cs_", "").substring(0, 12).toUpperCase();

    // Format address helper
    const formatAddress = (addr) => {
      if (!addr || !addr.address) return "Not provided";
      const a = addr.address;
      return [
        addr.name,
        a.line1,
        a.line2,
        `${a.city}, ${a.state} ${a.postal_code}`,
        a.country,
      ]
        .filter(Boolean)
        .join("\n");
    };

    const shippingAddress = formatAddress(shipping);
    const billingAddress  = formatAddress(billing);

    // Line items
    const lineItems = (session.line_items?.data || [])
      .map((item) => `${item.description || item.price?.nickname || "Item"} × ${item.quantity}`)
      .join(", ") || "956 MARS Branded Cap";

    // ── 3. Send customer confirmation email ─────────────────────────────────
    if (customerEmail) {
      await sendEmail({
        apiKey: RESEND_API_KEY,
        from: `956 MARS <${FROM_EMAIL}>`,
        to: customerEmail,
        subject: `Order Confirmed ✦ #${orderShort} — 956 MARS`,
        html: customerEmailHTML({
          customerName,
          orderShort,
          orderId,
          lineItems,
          shippingAddress,
          billingAddress,
          amountTotal,
          currency,
        }),
      });
    }

    // ── 4. Send admin notification email ────────────────────────────────────
    if (ADMIN_EMAIL) {
      await sendEmail({
        apiKey: RESEND_API_KEY,
        from: `956 MARS Orders <${FROM_EMAIL}>`,
        to: ADMIN_EMAIL,
        subject: `🚀 New Order #${orderShort} — $${amountTotal} — FULFILL NOW`,
        html: adminEmailHTML({
          customerName,
          customerEmail,
          orderShort,
          orderId,
          lineItems,
          shippingAddress,
          billingAddress,
          amountTotal,
          currency,
        }),
      });
    }

    // ── 5. Return order data to the success page ─────────────────────────────
    return {
      statusCode: 200,
      headers,
      body: JSON.stringify({
        orderId,
        orderShort,
        customerName,
        customerEmail,
        lineItems,
        shippingAddress,
        billingAddress,
        amountTotal,
        currency,
      }),
    };
  } catch (err) {
    console.error("get-order error:", err);
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: "Internal server error" }),
    };
  }
};

// ── Email sender helper ──────────────────────────────────────────────────────
async function sendEmail({ apiKey, from, to, subject, html }) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from, to, subject, html }),
  });
  if (!res.ok) {
    const err = await res.json();
    console.error("Resend error:", err);
  }
}

// ── Customer email HTML ──────────────────────────────────────────────────────
function customerEmailHTML({ customerName, orderShort, orderId, lineItems, shippingAddress, billingAddress, amountTotal, currency }) {
  const addr = shippingAddress.replace(/\n/g, "<br>");
  return `<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0">
<title>Order Confirmed — 956 MARS</title></head>
<body style="margin:0;padding:0;background:#080910;font-family:'Helvetica Neue',Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#080910;padding:40px 20px;">
  <tr><td align="center">
    <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;">

      <!-- Header -->
      <tr><td style="background:#0D0E14;border:1px solid rgba(255,255,255,.08);border-radius:8px 8px 0 0;padding:36px 40px;text-align:center;">
        <p style="margin:0 0 8px;font-family:monospace;font-size:11px;letter-spacing:.22em;text-transform:uppercase;color:rgba(240,238,248,.45);">956 MARS</p>
        <h1 style="margin:0;font-family:monospace;font-weight:900;font-size:28px;letter-spacing:.04em;background:linear-gradient(115deg,#FF4E1A,#E8A020);-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text;">ORDER CONFIRMED</h1>
        <p style="margin:12px 0 0;font-size:13px;color:rgba(240,238,248,.55);letter-spacing:.06em;">From the Valley to the Stars ✦</p>
      </td></tr>

      <!-- Body -->
      <tr><td style="background:#0F1018;border-left:1px solid rgba(255,255,255,.08);border-right:1px solid rgba(255,255,255,.08);padding:36px 40px;">
        <p style="margin:0 0 24px;font-size:15px;color:rgba(240,238,248,.78);line-height:1.7;">Hey ${customerName},</p>
        <p style="margin:0 0 28px;font-size:15px;color:rgba(240,238,248,.78);line-height:1.7;">Your order is confirmed and being prepared for launch. We'll notify you once it ships.</p>

        <!-- Order ID box -->
        <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:28px;background:#161820;border:1px solid rgba(255,78,26,.2);border-radius:6px;">
          <tr><td style="padding:20px 24px;">
            <p style="margin:0 0 4px;font-family:monospace;font-size:10px;letter-spacing:.2em;text-transform:uppercase;color:rgba(240,238,248,.4);">Order Number</p>
            <p style="margin:0;font-family:monospace;font-weight:700;font-size:20px;color:#FF4E1A;letter-spacing:.08em;">#${orderShort}</p>
            <p style="margin:4px 0 0;font-family:monospace;font-size:10px;color:rgba(240,238,248,.25);word-break:break-all;">${orderId}</p>
          </td></tr>
        </table>

        <!-- Details grid -->
        <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:8px;">
          <tr>
            <td width="50%" valign="top" style="padding-right:12px;">
              <table width="100%" cellpadding="0" cellspacing="0" style="background:#161820;border:1px solid rgba(255,255,255,.07);border-radius:6px;">
                <tr><td style="padding:18px 20px;">
                  <p style="margin:0 0 8px;font-family:monospace;font-size:10px;letter-spacing:.2em;text-transform:uppercase;color:rgba(240,238,248,.4);">Item(s)</p>
                  <p style="margin:0;font-size:13px;color:rgba(240,238,248,.78);line-height:1.6;">${lineItems}</p>
                </td></tr>
              </table>
            </td>
            <td width="50%" valign="top" style="padding-left:12px;">
              <table width="100%" cellpadding="0" cellspacing="0" style="background:#161820;border:1px solid rgba(255,255,255,.07);border-radius:6px;">
                <tr><td style="padding:18px 20px;">
                  <p style="margin:0 0 8px;font-family:monospace;font-size:10px;letter-spacing:.2em;text-transform:uppercase;color:rgba(240,238,248,.4);">Total</p>
                  <p style="margin:0;font-family:monospace;font-weight:700;font-size:18px;color:#F0EEF8;">${currency} $${amountTotal}</p>
                </td></tr>
              </table>
            </td>
          </tr>
        </table>

        <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:28px;margin-top:12px;">
          <tr>
            <td width="50%" valign="top" style="padding-right:12px;">
              <table width="100%" cellpadding="0" cellspacing="0" style="background:#161820;border:1px solid rgba(255,255,255,.07);border-radius:6px;">
                <tr><td style="padding:18px 20px;">
                  <p style="margin:0 0 8px;font-family:monospace;font-size:10px;letter-spacing:.2em;text-transform:uppercase;color:rgba(240,238,248,.4);">Ship To</p>
                  <p style="margin:0;font-size:13px;color:rgba(240,238,248,.78);line-height:1.7;">${addr}</p>
                </td></tr>
              </table>
            </td>
            <td width="50%" valign="top" style="padding-left:12px;">
              <table width="100%" cellpadding="0" cellspacing="0" style="background:#161820;border:1px solid rgba(255,255,255,.07);border-radius:6px;">
                <tr><td style="padding:18px 20px;">
                  <p style="margin:0 0 8px;font-family:monospace;font-size:10px;letter-spacing:.2em;text-transform:uppercase;color:rgba(240,238,248,.4);">Billing</p>
                  <p style="margin:0;font-size:13px;color:rgba(240,238,248,.78);line-height:1.7;">${billingAddress.replace(/\n/g,"<br>")}</p>
                </td></tr>
              </table>
            </td>
          </tr>
        </table>

        <p style="margin:0;font-size:14px;color:rgba(240,238,248,.5);line-height:1.7;">Questions? Reply to this email or call us at <a href="tel:9563672273" style="color:#FF4E1A;text-decoration:none;">956-367-2273</a>.</p>
      </td></tr>

      <!-- Footer -->
      <tr><td style="background:#0D0E14;border:1px solid rgba(255,255,255,.08);border-top:none;border-radius:0 0 8px 8px;padding:24px 40px;text-align:center;">
        <p style="margin:0 0 6px;font-family:monospace;font-size:10px;letter-spacing:.2em;text-transform:uppercase;color:rgba(240,238,248,.3);">956 MARS · From the Valley to the Stars</p>
        <p style="margin:0;font-size:11px;color:rgba(240,238,248,.2);">956mars.com</p>
      </td></tr>

    </table>
  </td></tr>
</table>
</body>
</html>`;
}

// ── Admin email HTML ─────────────────────────────────────────────────────────
function adminEmailHTML({ customerName, customerEmail, orderShort, orderId, lineItems, shippingAddress, billingAddress, amountTotal, currency }) {
  const addr = shippingAddress.replace(/\n/g, "<br>");
  return `<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0">
<title>New Order — 956 MARS</title></head>
<body style="margin:0;padding:0;background:#080910;font-family:'Helvetica Neue',Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#080910;padding:40px 20px;">
  <tr><td align="center">
    <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;">

      <!-- Header -->
      <tr><td style="background:#1a0a06;border:1px solid rgba(255,78,26,.3);border-radius:8px 8px 0 0;padding:32px 40px;text-align:center;">
        <p style="margin:0 0 6px;font-family:monospace;font-size:11px;letter-spacing:.22em;text-transform:uppercase;color:rgba(255,78,26,.7);">ACTION REQUIRED</p>
        <h1 style="margin:0;font-family:monospace;font-weight:900;font-size:26px;letter-spacing:.04em;color:#FF4E1A;">🚀 NEW ORDER — FULFILL IT</h1>
        <p style="margin:10px 0 0;font-family:monospace;font-size:14px;color:rgba(255,78,26,.6);">#${orderShort}</p>
      </td></tr>

      <!-- Body -->
      <tr><td style="background:#0F1018;border-left:1px solid rgba(255,255,255,.08);border-right:1px solid rgba(255,255,255,.08);padding:36px 40px;">

        <!-- Customer info -->
        <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:20px;background:#161820;border:1px solid rgba(255,78,26,.2);border-radius:6px;">
          <tr><td style="padding:20px 24px;">
            <p style="margin:0 0 4px;font-family:monospace;font-size:10px;letter-spacing:.2em;text-transform:uppercase;color:rgba(240,238,248,.4);">Customer</p>
            <p style="margin:0 0 4px;font-size:16px;font-weight:700;color:#F0EEF8;">${customerName}</p>
            <p style="margin:0;font-size:13px;color:rgba(240,238,248,.55);">${customerEmail}</p>
          </td></tr>
        </table>

        <!-- Order details -->
        <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:12px;">
          <tr>
            <td width="50%" valign="top" style="padding-right:8px;">
              <table width="100%" cellpadding="0" cellspacing="0" style="background:#161820;border:1px solid rgba(255,255,255,.07);border-radius:6px;">
                <tr><td style="padding:16px 18px;">
                  <p style="margin:0 0 6px;font-family:monospace;font-size:10px;letter-spacing:.2em;text-transform:uppercase;color:rgba(240,238,248,.4);">Item(s)</p>
                  <p style="margin:0;font-size:13px;color:#F0EEF8;line-height:1.6;">${lineItems}</p>
                </td></tr>
              </table>
            </td>
            <td width="50%" valign="top" style="padding-left:8px;">
              <table width="100%" cellpadding="0" cellspacing="0" style="background:#161820;border:1px solid rgba(255,255,255,.07);border-radius:6px;">
                <tr><td style="padding:16px 18px;">
                  <p style="margin:0 0 6px;font-family:monospace;font-size:10px;letter-spacing:.2em;text-transform:uppercase;color:rgba(240,238,248,.4);">Total Paid</p>
                  <p style="margin:0;font-family:monospace;font-weight:700;font-size:20px;color:#22c55e;">${currency} $${amountTotal}</p>
                </td></tr>
              </table>
            </td>
          </tr>
        </table>

        <!-- Shipping address — most important for fulfillment -->
        <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:12px;">
          <tr><td style="background:#0a1a0a;border:1px solid rgba(34,197,94,.25);border-radius:6px;padding:20px 24px;">
            <p style="margin:0 0 8px;font-family:monospace;font-size:10px;letter-spacing:.2em;text-transform:uppercase;color:rgba(34,197,94,.7);">📦 Ship To (Use This)</p>
            <p style="margin:0;font-size:14px;color:#F0EEF8;line-height:1.8;font-weight:600;">${addr}</p>
          </td></tr>
        </table>

        <!-- Billing -->
        <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:24px;">
          <tr><td style="background:#161820;border:1px solid rgba(255,255,255,.07);border-radius:6px;padding:16px 20px;">
            <p style="margin:0 0 6px;font-family:monospace;font-size:10px;letter-spacing:.2em;text-transform:uppercase;color:rgba(240,238,248,.4);">Billing Address</p>
            <p style="margin:0;font-size:13px;color:rgba(240,238,248,.65);line-height:1.7;">${billingAddress.replace(/\n/g,"<br>")}</p>
          </td></tr>
        </table>

        <!-- Full order ID -->
        <p style="margin:0;font-family:monospace;font-size:10px;color:rgba(240,238,248,.25);word-break:break-all;">Stripe Session: ${orderId}</p>
      </td></tr>

      <!-- Footer -->
      <tr><td style="background:#0D0E14;border:1px solid rgba(255,255,255,.08);border-top:none;border-radius:0 0 8px 8px;padding:20px 40px;text-align:center;">
        <p style="margin:0;font-family:monospace;font-size:10px;letter-spacing:.18em;text-transform:uppercase;color:rgba(240,238,248,.25);">956 MARS Admin Notification</p>
      </td></tr>

    </table>
  </td></tr>
</table>
</body>
</html>`;
}