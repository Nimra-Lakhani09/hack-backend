import express from 'express';
import multer from 'multer';
import ProviderProfile from '../models/ProviderProfile.js';
import { protect, requireRole } from '../middleware/auth.js';
import { getIO } from '../services/socket.js';
import { uploadToCloudinary } from '../config/cloudinary.js';

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'application/pdf'];
    if (!allowed.includes(file.mimetype)) {
      const err = new Error('Upload a JPG, PNG or PDF');
      err.statusCode = 400;
      return cb(err);
    }
    cb(null, true);
  }
});

const handleUpload = (req, res, next) => {
  upload.fields([
    { name: 'cnic', maxCount: 1 },
    { name: 'certificate', maxCount: 1 }
  ])(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ message: 'Each file must be 5 MB or smaller' });
    }
    return res.status(err.statusCode || 400).json({ message: err.message || 'File upload failed' });
  });
};

router.post('/apply', protect, requireRole('provider'), handleUpload, async (req, res, next) => {
  try {
    const { bio, experienceYears } = req.body;
    const categories = [].concat(req.body.categories || []).filter(Boolean);
    const areas = [].concat(req.body.areas || []).filter(Boolean);

    if (!categories.length || !areas.length) {
      return res.status(400).json({ message: 'Choose at least one category and one area' });
    }
    if (!bio || bio.trim().length < 30) {
      return res.status(400).json({ message: 'Bio must be at least 30 characters' });
    }
    if (!req.files?.cnic?.[0] || !req.files?.certificate?.[0]) {
      return res.status(400).json({ message: 'Both CNIC and certificate documents are required' });
    }

    const [cnicUpload, certUpload] = await Promise.all([
      uploadToCloudinary(req.files.cnic[0].buffer, 'sahulat/cnic'),
      uploadToCloudinary(req.files.certificate[0].buffer, 'sahulat/certificates')
    ]);

    const documents = [
      { label: 'CNIC Document', url: cnicUpload.secure_url },
      { label: 'Certificate / Work Proof', url: certUpload.secure_url }
    ];

    const profile = await ProviderProfile.findOneAndUpdate(
      { user: req.user._id },
      {
        bio: bio.trim(),
        experienceYears: Number(experienceYears) || 0,
        categories,
        areas,
        documents,
        applicationStatus: 'pending',
        reviewNote: ''
      },
      { upsert: true, new: true }
    );

    getIO()?.to('admin').emit('dashboard:update');
    res.status(201).json({ profile });
  } catch (err) {
    next(err);
  }
});

export default router;