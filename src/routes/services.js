import express from 'express';
import Service from '../models/Service.js';
import ProviderProfile from '../models/ProviderProfile.js';

const router = express.Router();

const CATEGORIES = [
  { key: 'home', name: 'Home Maintenance' },
  { key: 'health', name: 'Health & Care' },
  { key: 'bills', name: 'Bills & Errands' },
  { key: 'tutoring', name: 'Home Tutoring' }
];

router.get('/categories', (req, res) => {
  res.json({ data: CATEGORIES });
});

router.get('/', async (req, res, next) => {
  try {
    const { category, q } = req.query;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 12));

    const filter = { active: true };
    if (category) filter.category = category;
    if (q) {
      filter.$or = [
        { name: { $regex: q, $options: 'i' } },
        { description: { $regex: q, $options: 'i' } }
      ];
    }

    const total = await Service.countDocuments(filter);
    const data = await Service.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    res.json({
      data,
      page,
      pages: Math.max(1, Math.ceil(total / limit)),
      total
    });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const service = await Service.findById(req.params.id);
    if (!service) {
      return res.status(404).json({ message: 'Service not found' });
    }

    const profiles = await ProviderProfile.find({
      applicationStatus: 'approved',
      categories: service.category
    }).populate('user', 'name');

    const providers = profiles
      .filter((p) => p.user)
      .map((p) => ({
        _id: p._id,
        name: p.user.name,
        avgRating: p.avgRating,
        reviewCount: p.reviewCount,
        experienceYears: p.experienceYears,
        areas: p.areas
      }));

    res.json({ service, providers });
  } catch (err) {
    next(err);
  }
});

export default router;
