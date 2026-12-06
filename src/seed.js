import mongoose from 'mongoose';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import User from './models/User.js';
import Service from './models/Service.js';
import ProviderProfile from './models/ProviderProfile.js';
import Availability from './models/Availability.js';

dotenv.config();

const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/sahulat';

const seedData = async () => {
  try {
    console.log('Connecting to MongoDB...');
    await mongoose.connect(MONGO_URI);
    console.log('Connected successfully! Cleaning old data...');

    await User.deleteMany({});
    await Service.deleteMany({});
    await ProviderProfile.deleteMany({});
    await Availability.deleteMany({});

    const salt = await bcrypt.hash('User1234', 10);

    console.log('Creating users...');
    const admin = await User.create({
      name: 'Admin Profix',
      email: 'admin@profix.pk',
      password: salt,
      role: 'admin',
      phone: '03001234567',
      city: 'Karachi'
    });

    const customer = await User.create({
      name: 'Noor Fatima',
      email: 'noor@profix.pk',
      password: salt,
      role: 'customer',
      phone: '03007654321',
      city: 'Karachi',
      walletBalance: 15000
    });

    const providerUser = await User.create({
      name: 'Usman Technician',
      email: 'usman@profix.pk',
      password: salt,
      role: 'provider',
      phone: '03009876543',
      city: 'Karachi'
    });

    console.log('Creating services...');
    await Service.insertMany([
      {
        name: 'AC Repair & Gas Refill',
        category: 'home',
        basePrice: 3500,
        description: 'Complete AC servicing, deep chemical wash, and expert gas refill by certified technicians.',
        provider: providerUser._id
      },
      {
        name: 'O/A Level Home Tutor',
        category: 'tutoring',
        basePrice: 2500,
        description: 'Experienced home tutors for Mathematics, Physics, Chemistry, and English Literature.',
        provider: providerUser._id
      },
      {
        name: 'Emergency Plumbing & Leak Fix',
        category: 'home',
        basePrice: 1800,
        description: 'Fixing pipe leaks, sanitary installations, water motor repair, and tank cleaning.',
        provider: providerUser._id
      },
      {
        name: 'Professional Nursing Care',
        category: 'health',
        basePrice: 4000,
        description: 'Certified medical staff, elderly care, injections, and patient monitoring at your doorstep.',
        provider: providerUser._id
      },
      {
        name: 'UPS & Inverter Repair',
        category: 'bills',
        basePrice: 2200,
        description: 'Solar inverter setup, UPS battery maintenance, and electrical wiring inspection.',
        provider: providerUser._id
      }
    ]);

    console.log('Creating provider profile...');
    await ProviderProfile.create({
      user: providerUser._id,
      bio: 'Professional certified technician and home maintenance expert with over 8 years of experience.',
      experienceYears: 8,
      categories: ['home', 'bills'],
      areas: ['DHA', 'Clifton', 'Gulshan'],
      applicationStatus: 'approved'
    });

    console.log('Creating availability slots...');
    const today = new Date();
    for (let i = 0; i < 7; i++) {
      const d = new Date(today);
      d.setDate(today.getDate() + i);
      const dateStr = d.toISOString().split('T')[0];

      await Availability.create({
        provider: providerUser._id,
        date: dateStr,
        isFullyAvailable: true,
        slots: [
          { startTime: '08:00', endTime: '12:00', isBooked: false },
          { startTime: '12:00', endTime: '16:00', isBooked: false },
          { startTime: '16:00', endTime: '20:00', isBooked: false },
          { startTime: '20:00', endTime: '23:00', isBooked: false }
        ]
      });
    }

    console.log('Profix database seeded successfully!');
    process.exit(0);
  } catch (err) {
    console.error('Error seeding database:', err);
    process.exit(1);
  }
};

seedData();
