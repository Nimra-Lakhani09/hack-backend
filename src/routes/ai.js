import express from 'express';
import Service from '../models/Service.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();

const FAQ_EN = [
  {
    keys: ['ac', 'air', 'electric', 'plumb', 'repair', 'clean', 'home', 'maintenance'],
    reply: 'For home repairs, AC servicing, plumbing, or cleaning, open Services → Home Maintenance and pick a verified specialist in your area.'
  },
  {
    keys: ['doctor', 'nurse', 'dentist', 'health', 'physio', 'medical', 'checkup'],
    reply: 'You can book home nursing, physiotherapy, or dental visits under Services → Health & Care.'
  },
  {
    keys: ['bill', 'utility', 'errand', 'grocery', 'delivery', 'document'],
    reply: 'Need help with utility bills or city errands? Check Services → Bills & Errands.'
  },
  {
    keys: ['tutor', 'math', 'english', 'science', 'study', 'exam', 'teacher'],
    reply: 'Qualified home tutors for Maths, Science, and Languages are listed under Services → Home Tutoring.'
  },
  {
    keys: ['wallet', 'pay', 'topup', 'refund', 'money', 'balance'],
    reply: 'You can top up your Sahulat Wallet anytime from the Wallet tab. If you cancel a paid booking before work starts, your wallet is refunded automatically.'
  },
  {
    keys: ['track', 'status', 'where', 'receipt'],
    reply: 'Open My Bookings to see live status updates (Requested → Accepted → On the way → In Progress → Completed) or scan your receipt QR code.'
  }
];

const FAQ_UR = [
  {
    keys: ['ac', 'بجلی', 'پلمبر', 'صفائی', 'مرمت', 'گھر'],
    reply: 'گھر کی مرمت، اے سی سروس، پلمبنگ یا صفائی کے لیے Services میں جا کر Home Maintenance منتخب کریں۔'
  },
  {
    keys: ['ڈاکٹر', 'نرس', 'صحت', 'health', 'دانت'],
    reply: 'گھر پر نرسنگ، فزیوتھراپی یا طبی معائنے کے لیے Health & Care کی سروسز دیکھیں۔'
  },
  {
    keys: ['بل', 'سامان', 'bills', 'errand'],
    reply: 'یوٹیلیٹی بلز اور روزمرہ کاموں کے لیے Bills & Errands کی سروس بک کریں۔'
  },
  {
    keys: ['ٹیوٹر', 'پڑھائی', 'ریاضی', 'tutor', 'استاد'],
    reply: 'تجربہ کار ہوم ٹیوٹرز کے لیے Home Tutoring کی کیٹیگری دیکھیں۔'
  },
  {
    keys: ['والٹ', 'پیسے', 'ریفنڈ', 'wallet', 'pay'],
    reply: 'آپ Wallet سیکشن سے بیلنس شامل کر سکتے ہیں۔ کام شروع ہونے سے پہلے بکنگ منسوخ کرنے پر رقم خودکار طور پر واپس مل جاتی ہے۔'
  }
];

router.post('/chat', protect, async (req, res, next) => {
  try {
    const { message = '', lang = 'en' } = req.body;
    const text = String(message).trim();
    if (!text) return res.status(400).json({ message: 'Message is required' });

    // Optional live OpenAI call if OPENAI_API_KEY is configured
    if (process.env.OPENAI_API_KEY) {
      try {
        const services = await Service.find({ active: true }).select('name category basePrice');
        const catalog = services.map((s) => `${s.name} (${s.category}, Rs ${s.basePrice})`).join('; ');
        const aiRes = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${process.env.OPENAI_API_KEY}`
          },
          body: JSON.stringify({
            model: 'gpt-4o-mini',
            messages: [
              {
                role: 'system',
                content: `You are Sahulat Assistant in Karachi, Pakistan. Reply concisely in ${lang === 'ur' ? 'Urdu' : 'English'}. Available services: ${catalog}.`
              },
              { role: 'user', content: text }
            ],
            max_tokens: 180
          })
        });
        if (aiRes.ok) {
          const json = await aiRes.json();
          const reply = json.choices?.[0]?.message?.content?.trim();
          if (reply) return res.json({ reply, source: 'ai' });
        }
      } catch {
        // Fall through to FAQ matcher
      }
    }

    const lower = text.toLowerCase();
    const list = lang === 'ur' ? FAQ_UR : FAQ_EN;
    const hit = list.find((item) => item.keys.some((k) => lower.includes(k)));

    const fallback =
      lang === 'ur'
        ? 'میں گھر کی مرمت، صحت، بلز کی ادائیگی، ہوم ٹیوشن اور والٹ سے متعلق آپ کی رہنمائی کر سکتا ہوں۔ آپ کو کون سی سروس درکار ہے؟'
        : 'I can help you book Home Maintenance, Health & Care, Bills & Errands, or Home Tutoring services, or answer questions about your wallet and bookings. What do you need help with today?';

    res.json({
      reply: hit ? hit.reply : fallback,
      source: 'faq'
    });
  } catch (err) {
    next(err);
  }
});

export default router;
