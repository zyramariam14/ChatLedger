// Meta asks for a public privacy policy before an app can be published
export const privacy = (_req, res) => {
  const contact = String(process.env.CONTACT_EMAIL ?? '').replace(/[<>&"]/g, '');
  res.type('html').send(`<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>ChatLedger privacy policy</title>
<body style="font:16px/1.6 system-ui;max-width:640px;margin:40px auto;padding:0 16px">
<h1>ChatLedger privacy policy</h1>
<p>ChatLedger is a student project that turns WhatsApp messages into order drafts for a seller.</p>
<h2>What is collected</h2>
<p>When you message a seller who uses ChatLedger: your WhatsApp number and profile name, your messages,
and payment screenshots you send, including the amount, payer name and transaction number in them.</p>
<h2>How it is used</h2>
<p>Only to prepare, check and track your order. It is not sold or used for advertising.</p>
<h2>Who processes it</h2>
<p>Messages arrive through Meta's WhatsApp Business Platform. Records are stored in a Supabase database.
If AI reading is switched on, message text or screenshots are sent to Google's Gemini service.</p>
<h2>Deleting your data</h2>
<p>Ask the seller${contact ? `, or write to <a href="mailto:${contact}">${contact}</a>` : ''}, to have your data deleted.</p>
</body></html>`);
};
