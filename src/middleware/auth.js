import jwt from 'jsonwebtoken';
import User from '../models/User.js';

export const protect = async (req, res, next) => {
  try {
    let token = null;
    if (req.headers.authorization?.startsWith('Bearer ')) {
      token = req.headers.authorization.split(' ')[1];
    } else if (req.cookies?.sahulat_token) {
      token = req.cookies.sahulat_token;
    }

    if (!token) {
      return res.status(401).json({ message: 'Please log in to continue' });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'sahulat_jwt_secret_2026_key');
    const user = await User.findById(decoded.id);
    if (!user) {
      return res.status(401).json({ message: 'Account not found' });
    }

    req.user = user;
    next();
  } catch {
    res.status(401).json({ message: 'Session expired. Please log in again.' });
  }
};

export const requireRole = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return res.status(403).json({ message: 'You do not have permission for this action' });
  }
  next();
};
