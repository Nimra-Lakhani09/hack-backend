import express from 'express';
import mongoose from 'mongoose';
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

    // Matches documents where active is true OR active field is not set (e.g. seeded docs)
    const filter = { active: { $ne: false } };
    if (category && String(category).trim()) {
      filter.category = String(category).trim();
    }
    if (q && String(q).trim()) {
      const regex = { $regex: String(q).trim(), $options: 'i' };
      filter.$or = [{ name: regex }, { description: regex }];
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
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ message: 'Invalid service ID' });
    }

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
        avgRating: p.avgRating ?? 0,
        reviewCount: p.reviewCount ?? 0,
        experienceYears: p.experienceYears ?? 0,
        areas: p.areas || []
      }));

    res.json({ service, providers });
  } catch (err) {
    next(err);
  }
});

export default router;