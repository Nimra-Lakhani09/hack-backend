import express from 'express';
import multer from 'multer';
import ProviderProfile from '../models/ProviderProfile.js';
import Availability from '../models/Availability.js';
import Booking from '../models/Booking.js';
import { protect, requireRole } from '../middleware/auth.js';
import { getIO } from '../services/socket.js';
import { uploadToCloudinary } from '../config/cloudinary.js';

const router = express.Router();

// Memory storage for Cloudinary stream upload
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB limit
  fileFilter: (req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'application/pdf'];
    if (!allowed.includes(file.mimetype)) {
      return cb(new Error('Upload a JPG, PNG or PDF'));
    }
    cb(null, true);
  }
});

// ... (baqi GET routes same rahenge)

// Provider application submission with Cloudinary
router.post(
  '/apply',
  protect,
  requireRole('provider'),
  upload.fields([
    { name: 'cnic', maxCount: 1 },
    { name: 'certificate', maxCount: 1 }
  ]),
  async (req, res, next) => {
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

      // Upload both files to Cloudinary in parallel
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
  }
 
);

 export default router;