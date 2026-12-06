export const errorHandler = (err, req, res, next) => {
  if (err.name === 'MulterError') {
    return res.status(400).json({ message: err.code === 'LIMIT_FILE_SIZE' ? 'File must be 5 MB or smaller' : err.message });
  }
  if (err.name === 'ValidationError') {
    const msg = Object.values(err.errors).map((e) => e.message).join(', ');
    return res.status(400).json({ message: msg });
  }
  if (err.code === 11000) {
    return res.status(409).json({ message: 'Duplicate entry detected' });
  }
  console.error(err);
  res.status(err.status || 500).json({ message: err.message || 'Something went wrong' });
};
