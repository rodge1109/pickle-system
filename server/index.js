
function parseFacilitiesHelper(fac) {
  if (!fac) return [];
  if (Array.isArray(fac)) return fac;
  if (typeof fac === 'string') {
    try {
      const parsed = JSON.parse(fac);
      if (Array.isArray(parsed)) return parsed;
      if (fac.includes(',')) return fac.split(',').map(s => s.trim()).filter(Boolean);
      return [fac.trim()];
    } catch (_) {
      if (fac.includes(',')) return fac.split(',').map(s => s.trim()).filter(Boolean);
      return [fac.trim()];
    }
  }
  return [];
}
const express = require('express');
// ==================== MEMORY OPTIMIZATION & WATCHDOG ====================
// Protect against Render's 512MB RAM limit by proactively releasing heap
if (typeof global.gc === 'function') {
  console.log('[Memory Watchdog] Proactive Garbage Collection enabled (--expose-gc).');
} else {
  console.log('[Memory Watchdog] Running in standard mode. Consider adding --expose-gc.');
}

setInterval(() => {
  try {
    const mem = process.memoryUsage();
    const rssMB = Math.round(mem.rss / 1024 / 1024);
    const heapUsedMB = Math.round(mem.heapUsed / 1024 / 1024);
    
    if (typeof global.gc === 'function') {
      if (rssMB > 220 || heapUsedMB > 150) {
        global.gc();
        const after = process.memoryUsage();
        const afterRss = Math.round(after.rss / 1024 / 1024);
        const afterHeap = Math.round(after.heapUsed / 1024 / 1024);
        console.log(`[Memory Watchdog] Cleaned memory: RSS ${rssMB}MB -> ${afterRss}MB, Heap ${heapUsedMB}MB -> ${afterHeap}MB`);
      }
    }
  } catch (_) {}
}, 30000);

const cron = require('node-cron');
const http = require('http');
const { WebSocketServer } = require('ws');
const cors = require('cors');
const pool = require('./db');
const nodemailer = require('nodemailer');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const { OAuth2Client } = require('google-auth-library');
const { RtcTokenBuilder, RtcRole } = require('agora-access-token');
const googleClient = new OAuth2Client('791853418225-nnsmvmfnabhqlevkevbp8549mccha2he.apps.googleusercontent.com');
const axios = require('axios');
const admin = require('firebase-admin');
try {
  const serviceAccount = require('./firebase-admin-key.json');
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount)
  });
  global.firebaseAdmin = admin;
  console.log("Firebase Admin initialized successfully.");
} catch (error) {
  console.error("Firebase Admin initialization failed. Ensure firebase-admin-key.json exists.");
}
const app = express();
const server = http.createServer(app);
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json({ limit: '8mb' }));
app.use(express.urlencoded({ limit: '8mb', extended: true }));
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');
  next();
});
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    console.log(`[${new Date().toLocaleTimeString()}] ${req.method} ${req.url} - ${res.statusCode} (${Date.now() - start}ms)`);
  });
  next();
});

// ==================== FILE UPLOADS ====================
const { v2: cloudinary } = require('cloudinary');
const { CloudinaryStorage } = require('multer-storage-cloudinary');

cloudinary.config({ 
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME, 
  api_key: process.env.CLOUDINARY_API_KEY, 
  api_secret: process.env.CLOUDINARY_API_SECRET 
});

const storage = new CloudinaryStorage({
  cloudinary: cloudinary,
  params: async (req, file) => {
    const ext = path.extname(file.originalname).toLowerCase().substring(1);
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e6)}`;
    
    return {
      folder: 'queuing-system-uploads',
      format: ext === 'pdf' ? undefined : ext, // avoid setting format for pdf or raw
      resource_type: ext === 'pdf' ? 'raw' : 'auto',
      public_id: unique
    };
  },
});

const upload = multer({
  storage,
  limits: { 
    fileSize: 10 * 1024 * 1024, // 10 MB for files
    fieldSize: 10 * 1024 * 1024 // 10 MB for text fields (e.g. base64 images)
  },
  fileFilter: (_req, file, cb) => {
    const allowed = ['.pdf', '.png', '.jpg', '.jpeg'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowed.includes(ext)) cb(null, true);
    else cb(new Error('Only PDF, PNG, and JPG files are allowed'));
  },
});

// Serve uploaded files statically (kept for backward compatibility with old local files)
const UPLOADS_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR);
app.use('/uploads', express.static(UPLOADS_DIR));

// Privacy Policy Route for Google Play
app.get('/privacy', (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html>
    <head>
      <title>Privacy Policy - PickleBook App</title>
      <style>
        body { font-family: sans-serif; max-width: 800px; margin: 0 auto; padding: 20px; line-height: 1.6; }
        h1 { color: #333; }
        h2 { color: #555; }
      </style>
    </head>
    <body>
      <h1>Privacy Policy</h1>
      <p>Last updated: ${new Date().toLocaleDateString()}</p>
      <p>Thank you for choosing to be part of our community at PickleBook App. We are committed to protecting your personal information and your right to privacy.</p>
      
      <h2>1. Information We Collect</h2>
      <p>We collect personal information that you voluntarily provide to us when you register on the app, express an interest in obtaining information about us or our products and services, or otherwise contact us. The personal information that we collect depends on the context of your interactions with us and the app, the choices you make and the products and features you use. The personal information we collect may include the following:</p>
      <ul>
        <li>Names</li>
        <li>Phone numbers</li>
        <li>Email addresses</li>
        <li>Passwords</li>
        <li>Financial data (like GCash, PayMaya, or Bank Account numbers for Court Owners)</li>
      </ul>

      <h2>2. How We Use Your Information</h2>
      <p>We use personal information collected via our app for a variety of business purposes described below. We process your personal information for these purposes in reliance on our legitimate business interests, in order to enter into or perform a contract with you, with your consent, and/or for compliance with our legal obligations.</p>
      <ul>
        <li>To facilitate account creation and logon process.</li>
        <li>To manage user accounts.</li>
        <li>To fulfill and manage your bookings and payments.</li>
      </ul>

      <h2>3. Sharing Your Information</h2>
      <p>We only share information with your consent, to comply with laws, to provide you with services, to protect your rights, or to fulfill business obligations. For example, some of your information may be shared with Court Owners when you book a court.</p>

      <h2>4. Data Retention and Security</h2>
      <p>We will only keep your personal information for as long as it is necessary for the purposes set out in this privacy notice, unless a longer retention period is required or permitted by law. We have implemented appropriate technical and organizational security measures designed to protect the security of any personal information we process.</p>

      <h2>5. Contact Us</h2>
      <p>If you have questions or comments about this notice, you may email us at our provided contact email in the app.</p>
    </body>
    </html>
  `);
});

// Upload endpoint
app.post('/api/staff/upload', (req, res) => {
  upload.single('file')(req, res, (err) => {
    if (err) {
      return res.status(400).json({ success: false, message: err.message });
    }
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No file uploaded' });
    }
    // Cloudinary returns the secure URL in file.path
    const url = req.file.path;
    res.json({ success: true, url, originalName: req.file.originalname, mimeType: req.file.mimetype });
  });
});

// ==================== WEBSOCKET STAFF CHAT ====================

// Map: ws -> { name, window } - tracks connected staff
const wsClients = new Map();

const WS_OPEN = 1;

const wsBroadcast = (data) => {
  const msg = JSON.stringify(data);
  for (const ws of wsClients.keys()) {
    if (ws.readyState === WS_OPEN) ws.send(msg);
  }
};

const wsSendTo = (targetName, data) => {
  const msg = JSON.stringify(data);
  for (const [ws, info] of wsClients.entries()) {
    if (info.name === targetName && ws.readyState === WS_OPEN) ws.send(msg);
  }
};

const broadcastUsers = () => {
  const users = [...wsClients.values()];
  wsBroadcast({ type: 'users', users });
};

const wss = new WebSocketServer({ server, path: '/ws/staff-chat' });

wss.on('connection', (ws) => {
  wsClients.set(ws, { name: null, window: null });

  ws.on('message', async (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    const identity = wsClients.get(ws);

    if (msg.type === 'identify') {
      wsClients.set(ws, { name: msg.name, window: msg.window || null });
      broadcastUsers();
      // Send board history (last 80 messages)
      try {
        const { rows } = await pool.query(
          'SELECT * FROM staff_messages ORDER BY created_at DESC LIMIT 80'
        );
        ws.send(JSON.stringify({ type: 'history_board', messages: rows.reverse() }));
      } catch {}
      // Send PM history for this user
      try {
        const { rows } = await pool.query(
          `SELECT * FROM staff_pm WHERE from_name = $1 OR to_name = $1 ORDER BY created_at ASC`,
          [msg.name]
        );
        ws.send(JSON.stringify({ type: 'history_pm', messages: rows }));
      } catch {}
      return;
    }

    if (!identity.name) return; // not identified yet

    if (msg.type === 'board') {
      try {
        const { rows } = await pool.query(
          `INSERT INTO staff_messages (sender_name, sender_window, message, attachment_url, attachment_name, attachment_mime)
           VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
          [identity.name, identity.window, msg.message || null,
           msg.attachmentUrl || null, msg.attachmentName || null, msg.attachmentMime || null]
        );
        wsBroadcast({ type: 'board', ...rows[0] });
      } catch {}
    }

    if (msg.type === 'pm') {
      try {
        const { rows } = await pool.query(
          `INSERT INTO staff_pm (from_name, from_window, to_name, message, attachment_url, attachment_name, attachment_mime)
           VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
          [identity.name, identity.window, msg.to, msg.message || null,
           msg.attachmentUrl || null, msg.attachmentName || null, msg.attachmentMime || null]
        );
        const payload = { type: 'pm', ...rows[0] };
        wsSendTo(msg.to, payload);
        ws.send(JSON.stringify(payload));
      } catch {}
    }

    if (msg.type === 'pm_read') {
      try {
        await pool.query(`UPDATE staff_pm SET is_read = true WHERE to_name = $1 AND from_name = $2`, [identity.name, msg.from]);
      } catch {}
    }
  });

  ws.on('close', () => {
    wsClients.delete(ws);
    broadcastUsers();
  });
});

// Init messaging tables
const initMessagingTables = async () => {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS staff_messages (
      id SERIAL PRIMARY KEY,
      sender_name TEXT NOT NULL,
      sender_window TEXT,
      message TEXT,
      attachment_url TEXT,
      attachment_name TEXT,
      attachment_mime TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  // Add attachment columns if table already exists (migration)
  await pool.query(`ALTER TABLE staff_messages ADD COLUMN IF NOT EXISTS attachment_url TEXT`);
  await pool.query(`ALTER TABLE staff_messages ADD COLUMN IF NOT EXISTS attachment_name TEXT`);
  await pool.query(`ALTER TABLE staff_messages ADD COLUMN IF NOT EXISTS attachment_mime TEXT`);
  await pool.query(`ALTER TABLE staff_messages ALTER COLUMN message DROP NOT NULL`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS staff_pm (
      id SERIAL PRIMARY KEY,
      from_name TEXT NOT NULL,
      from_window TEXT,
      to_name TEXT NOT NULL,
      message TEXT,
      attachment_url TEXT,
      attachment_name TEXT,
      attachment_mime TEXT,
      is_read BOOLEAN DEFAULT false,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await pool.query(`ALTER TABLE staff_pm ADD COLUMN IF NOT EXISTS attachment_url TEXT`);
  await pool.query(`ALTER TABLE staff_pm ADD COLUMN IF NOT EXISTS attachment_name TEXT`);
  await pool.query(`ALTER TABLE staff_pm ADD COLUMN IF NOT EXISTS attachment_mime TEXT`);
  await pool.query(`ALTER TABLE staff_pm ALTER COLUMN message DROP NOT NULL`);

  // Password resets table
  await pool.query(`
    CREATE TABLE IF NOT EXISTS password_resets (
      id SERIAL PRIMARY KEY,
      email TEXT NOT NULL,
      otp TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  // Corporate Accounts table
  await pool.query(`
    CREATE TABLE IF NOT EXISTS corporate_accounts (
      id SERIAL PRIMARY KEY,
      account_number TEXT UNIQUE NOT NULL,
      company_name TEXT NOT NULL,
      contact_person TEXT,
      contact_email TEXT,
      contact_phone TEXT,
      credit_limit DECIMAL(12, 2) DEFAULT 0,
      balance DECIMAL(12, 2) DEFAULT 0,
      status TEXT DEFAULT 'active',
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  // Add corporate_account_id to appointments if not exists
  await pool.query(`ALTER TABLE appointments ADD COLUMN IF NOT EXISTS corporate_account_id INTEGER REFERENCES corporate_accounts(id)`);
  await pool.query(`ALTER TABLE appointments ADD COLUMN IF NOT EXISTS payment_method TEXT DEFAULT 'cash'`);

  try {
    await pool.query(`ALTER TABLE pickle_appointment ADD COLUMN IF NOT EXISTS open_play_type VARCHAR(50)`);
  } catch(e) {
    console.error('Error migrating pickle_appointment:', e);
  }

  // Users table for Passenger/App authentication
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      full_name TEXT NOT NULL,
      email TEXT UNIQUE,
      phone_number TEXT NOT NULL,
      password TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  // Pickle Courts table (copied from services)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS pickle_courts (
        id SERIAL PRIMARY KEY,
        owner_email TEXT,
        name VARCHAR(255) NOT NULL,
        duration INTEGER DEFAULT 30,
        base_price DECIMAL(10, 2) DEFAULT 0,
        hourly_prices JSONB DEFAULT '[]'::jsonb,
        description TEXT,
        active BOOLEAN DEFAULT true,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  // Migration for pickle_courts (drop price, add base_price and hourly_prices if missing)
  try {
    await pool.query(`ALTER TABLE pickle_courts ADD COLUMN IF NOT EXISTS base_price DECIMAL(10, 2) DEFAULT 0`);
    await pool.query(`ALTER TABLE pickle_courts ADD COLUMN IF NOT EXISTS hourly_prices JSONB DEFAULT '[]'::jsonb`);
    await pool.query(`ALTER TABLE pickle_courts ADD COLUMN IF NOT EXISTS latitude DECIMAL(10, 8)`);
    await pool.query(`ALTER TABLE pickle_courts ADD COLUMN IF NOT EXISTS longitude DECIMAL(11, 8)`);
    await pool.query(`ALTER TABLE pickle_courts DROP COLUMN IF EXISTS price`);
  } catch(e) {
    console.error('Error migrating pickle_courts:', e);
  }
};

initMessagingTables().catch(err => console.error('Messaging table init error:', err));

// ==================== CLINIC SETTINGS CACHE ====================

let clinicSettings = {};

const loadSettings = async () => {
  try {
    const { rows } = await pool.query('SELECT key, value FROM clinic_settings');
    clinicSettings = {};
    rows.forEach(r => { clinicSettings[r.key] = r.value; });
  } catch (_) {}
};

const getSetting = (key, fallback = '') => clinicSettings[key] ?? fallback;

const applyTemplate = (template, vars) => {
  return (template || '')
    .replace(/{name}/g,        vars.name        || '')
    .replace(/{date}/g,        vars.date        || '')
    .replace(/{time}/g,        vars.time        || '')
    .replace(/{service}/g,     vars.service     || '')
    .replace(/{ref}/g,         String(vars.ref  || ''))
    .replace(/{cancel_url}/g,  vars.cancel_url  || '')
    .replace(/{clinic_name}/g, vars.clinic_name || '')
    .replace(/{address}/g,     vars.address     || '')
    .replace(/{phone}/g,       vars.phone       || '')
    .replace(/{primary_color}/g, vars.primary_color || '#10b981')
    .replace(/{accent_color}/g, vars.accent_color  || '#E4FE7B')
    .replace(/{font_family}/g,  vars.font_family   || 'Arial, sans-serif')
    .replace(/{old_date}/g,    vars.old_date    || '')
    .replace(/{old_time}/g,    vars.old_time    || '');
};

// Simple in-memory session store (for demo - use Redis in production)
const sessions = new Map();

// Email transporter configuration
const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS
  }
});

// Base URL for the frontend (change this in production)
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';

// Semaphore SMS API configuration
const SEMAPHORE_API_KEY = process.env.SEMAPHORE_API_KEY || '';
const SEMAPHORE_SENDER_NAME = process.env.SEMAPHORE_SENDER_NAME || 'CLINIC';

// Function to send SMS via Semaphore
const sendSMS = async (phoneNumber, message) => {
  if (!SEMAPHORE_API_KEY) {
    console.log('SMS not sent - SEMAPHORE_API_KEY not configured');
    return false;
  }

  try {
    // Format phone number for Philippines (remove leading 0, add 63)
    let formattedNumber = phoneNumber.replace(/[^0-9]/g, '');
    if (formattedNumber.startsWith('0')) {
      formattedNumber = '63' + formattedNumber.substring(1);
    } else if (!formattedNumber.startsWith('63')) {
      formattedNumber = '63' + formattedNumber;
    }

    const response = await fetch('https://api.semaphore.co/api/v4/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        apikey: SEMAPHORE_API_KEY,
        number: formattedNumber,
        message: message,
        sendername: SEMAPHORE_SENDER_NAME
      })
    });

    const data = await response.json();
    console.log('SMS sent to:', formattedNumber, data);
    return true;
  } catch (error) {
    console.error('SMS error:', error);
    return false;
  }
};

// ==================== DEFAULT EMAIL TEMPLATES ====================

const DEFAULT_CONFIRMATION_HTML = `
      <div style="font-family: {font_family}; max-width: 600px; margin: 0 auto; padding: 20px; color: #161616;">
        <div style="background: {primary_color}; padding: 30px; text-align: center;">
          <h1 style="color: {accent_color}; margin: 0; font-size: 28px; text-transform: uppercase; letter-spacing: 2px;">{clinic_name}</h1>
        </div>
        <div style="padding: 40px; background: #ffffff; border: 1px solid #e0e0e0; border-top: none;">
          <h2 style="color: {primary_color}; margin-top: 0; font-size: 22px;">Appointment Confirmed!</h2>
          <p>Dear <strong>{name}</strong>,</p>
          <p>Your appointment has been successfully booked. Here are your details:</p>
          <div style="background: #f4f4f4; padding: 25px; border-left: 4px solid {primary_color}; margin: 30px 0;">
            <p style="margin: 5px 0;"><strong>Service:</strong> {service}</p>
            <p style="margin: 5px 0;"><strong>Date:</strong> {date}</p>
            <p style="margin: 5px 0;"><strong>Time:</strong> {time}</p>
            <p style="margin: 5px 0;"><strong>Reference ID:</strong> #{ref}</p>
          </div>
          <p style="color: #666; font-size: 14px;">Please arrive 10 minutes before your scheduled time.</p>
          <div style="margin: 40px 0; text-align: center;">
            <a href="{cancel_url}" style="display: inline-block; padding: 15px 30px; background: {primary_color}; color: {accent_color}; text-decoration: none; font-weight: bold; text-transform: uppercase; letter-spacing: 1px; font-size: 13px;">
              Manage Appointment
            </a>
          </div>
          <div style="margin-top: 40px; padding-top: 20px; border-top: 1px solid #eeeeee;">
            <p style="color: #999; font-size: 11px; line-height: 1.6;">
              {clinic_name}<br>
              {address}<br>
              Phone: {phone}
            </p>
          </div>
        </div>
      </div>`;

const DEFAULT_CANCELLATION_HTML = `
      <div style="font-family: {font_family}; max-width: 600px; margin: 0 auto; padding: 20px; color: #161616;">
        <div style="background: #dc2626; padding: 30px; text-align: center;">
          <h1 style="color: #ffffff; margin: 0; font-size: 28px; text-transform: uppercase; letter-spacing: 2px;">{clinic_name}</h1>
        </div>
        <div style="padding: 40px; background: #ffffff; border: 1px solid #e0e0e0; border-top: none;">
          <h2 style="color: #dc2626; margin-top: 0; font-size: 22px;">Appointment Cancelled</h2>
          <p>Dear <strong>{name}</strong>,</p>
          <p>Your appointment has been successfully cancelled. Here were the details:</p>
          <div style="background: #f4f4f4; padding: 25px; border-left: 4px solid #dc2626; margin: 30px 0; opacity: 0.7;">
            <p style="text-decoration: line-through; margin: 5px 0;"><strong>Service:</strong> {service}</p>
            <p style="text-decoration: line-through; margin: 5px 0;"><strong>Date:</strong> {date}</p>
            <p style="text-decoration: line-through; margin: 5px 0;"><strong>Time:</strong> {time}</p>
            <p style="margin: 5px 0;"><strong>Reference ID:</strong> #{ref}</p>
          </div>
          <p style="color: #666; font-size: 14px;">If you need to book a new appointment, please visit our website or contact us.</p>
          <div style="margin-top: 40px; padding-top: 20px; border-top: 1px solid #eeeeee;">
            <p style="color: #999; font-size: 11px; line-height: 1.6;">
              {clinic_name}<br>
              {address}<br>
              Phone: {phone}
            </p>
          </div>
        </div>
      </div>`;

const DEFAULT_RESCHEDULE_HTML = `
      <div style="font-family: {font_family}; max-width: 600px; margin: 0 auto; padding: 20px; color: #161616;">
        <div style="background: {primary_color}; padding: 30px; text-align: center;">
          <h1 style="color: {accent_color}; margin: 0; font-size: 28px; text-transform: uppercase; letter-spacing: 2px;">{clinic_name}</h1>
        </div>
        <div style="padding: 40px; background: #ffffff; border: 1px solid #e0e0e0; border-top: none;">
          <h2 style="color: {primary_color}; margin-top: 0; font-size: 22px;">Appointment Rescheduled</h2>
          <p>Dear <strong>{name}</strong>,</p>
          <p>Your appointment has been rescheduled. Here are your new details:</p>
          <div style="background: #f4f4f4; padding: 25px; border-left: 4px solid {primary_color}; margin: 30px 0;">
            <p style="margin: 5px 0;"><strong>Service:</strong> {service}</p>
            <p style="margin: 5px 0;"><strong>New Date:</strong> {date}</p>
            <p style="margin: 5px 0;"><strong>New Time:</strong> {time}</p>
            <p style="color: #888; text-decoration: line-through; font-size: 12px; margin: 10px 0 0 0;">Previous: {old_date} at {old_time}</p>
            <p style="margin: 5px 0;"><strong>Reference ID:</strong> #{ref}</p>
          </div>
          <p style="color: #666; font-size: 14px;">Please arrive 10 minutes before your scheduled time.</p>
          <div style="margin-top: 40px; padding-top: 20px; border-top: 1px solid #eeeeee;">
            <p style="color: #999; font-size: 11px; line-height: 1.6;">
              {clinic_name}<br>
              {address}<br>
              Phone: {phone}
            </p>
          </div>
        </div>
      </div>`;

const DEFAULT_REMINDER_HTML = `
      <div style="font-family: {font_family}; max-width: 600px; margin: 0 auto; padding: 20px; color: #161616;">
        <div style="background: {primary_color}; padding: 30px; text-align: center;">
          <h1 style="color: {accent_color}; margin: 0; font-size: 28px; text-transform: uppercase; letter-spacing: 2px;">{clinic_name}</h1>
        </div>
        <div style="padding: 40px; background: #ffffff; border: 1px solid #e0e0e0; border-top: none;">
          <h2 style="color: {primary_color}; margin-top: 0; font-size: 22px;">Appointment Reminder</h2>
          <p>Dear <strong>{name}</strong>,</p>
          <p>This is a friendly reminder that you have an appointment <strong>tomorrow</strong>.</p>
          <div style="background: #f4f4f4; padding: 25px; border-left: 4px solid {primary_color}; margin: 30px 0;">
            <p style="margin: 5px 0;"><strong>Service:</strong> {service}</p>
            <p style="margin: 5px 0;"><strong>Date:</strong> {date}</p>
            <p style="margin: 5px 0;"><strong>Time:</strong> {time}</p>
            <p style="margin: 5px 0;"><strong>Reference ID:</strong> #{ref}</p>
          </div>
          <p style="color: #666; font-size: 14px;">Please arrive 10 minutes before your scheduled time.</p>
          <p style="color: #666; font-size: 14px;">If you need to cancel or reschedule, please contact us as soon as possible.</p>
          <div style="margin-top: 40px; padding-top: 20px; border-top: 1px solid #eeeeee;">
            <p style="color: #999; font-size: 11px; line-height: 1.6;">
              {clinic_name}<br>
              {address}<br>
              Phone: {phone}
            </p>
          </div>
        </div>
      </div>`;

// ==================== EMAIL / SMS HELPERS ====================

const makeVars = (appointment, cancelUrl = '') => ({
  name:        appointment.full_name,
  date:        appointment.preferred_date,
  time:        appointment.preferred_time,
  service:     appointment.service_type,
  ref:         appointment.id,
  cancel_url:  cancelUrl,
  clinic_name: getSetting('clinic_name', 'HealthCare Clinic'),
  address:     getSetting('clinic_address', 'Cantecson, Gairan, Bogo City, Cebu'),
  phone:       getSetting('clinic_phone', '+63 912 345 6789'),
  primary_color: getSetting('email_primary_color', '#10b981'),
  accent_color:  getSetting('email_accent_color', '#E4FE7B'),
  font_family:   getSetting('email_font_family', 'Arial, sans-serif'),
});

// Function to send confirmation email
const sendConfirmationEmail = async (appointment) => {
  const cancelUrl = `${FRONTEND_URL}?page=my-appointment&token=${appointment.cancel_token}`;
  const vars = makeVars(appointment, cancelUrl);

  // Dynamic transporter based on settings
  let activeTransporter = transporter;
  const customHost = getSetting('email_smtp_host');
  if (customHost) {
    activeTransporter = nodemailer.createTransport({
      host: customHost,
      port: parseInt(getSetting('email_smtp_port', '587')),
      auth: {
        user: getSetting('email_smtp_user'),
        pass: getSetting('email_smtp_pass')
      }
    });
  }

  try {
    await activeTransporter.sendMail({
      from: `"${getSetting('clinic_name', 'HealthCare Clinic')}" <${getSetting('email_smtp_user', process.env.EMAIL_USER)}>`,
      to: appointment.email,
      subject: applyTemplate(getSetting('email_confirmation_subject', 'Appointment Confirmation - {clinic_name}'), vars),
      html:    applyTemplate(getSetting('email_confirmation_body',    DEFAULT_CONFIRMATION_HTML), vars),
    });
    console.log('Confirmation email sent to:', appointment.email);
    return true;
  } catch (error) {
    console.error('Error sending email:', error);
    return false;
  }
};

// Clean up expired holds every minute
cron.schedule('* * * * *', async () => {
  try {
    const res = await pool.query(`DELETE FROM pickle_appointment WHERE status = 'held' AND created_at < NOW() - INTERVAL '5 minutes'`);
    if (res.rowCount > 0) {
      console.log(`Cleaned up ${res.rowCount} expired held slots.`);
    }
  } catch (error) {
    console.error('Error cleaning up held slots:', error);
  }
});

// Hold an appointment slot
const holdRateLimitMap = new Map(); // ip -> timestamp array

const getSafeClientIp = (req) => {
  try {
    const xff = req.headers ? req.headers['x-forwarded-for'] : null;
    if (xff) {
      return (Array.isArray(xff) ? xff[0] : xff).toString().split(',')[0].trim();
    }
    if (req.ip) return req.ip.toString();
    if (req.socket && req.socket.remoteAddress) return req.socket.remoteAddress.toString();
  } catch (_) {}
  return 'unknown';
};

// Hold an appointment slot

// Health & Version check endpoint
app.get('/api/health', (req, res) => {
  res.json({
    status: 'healthy',
    version: '2.5.0',
    botDefense: 'active',
    timestamp: new Date().toISOString()
  });
});

// Legacy hold endpoint - strictly block unverified requests
app.post('/api/appointments/hold', (req, res) => {
  return res.status(403).json({
    success: false,
    message: 'Forbidden: Please update app. hold-v2-secure with appSecret is required.'
  });
});
app.post('/api/appointments/hold-v2-secure', async (req, res) => {
  try {
    const { preferredDate, preferredTimes, serviceType, email, appSecret, previousHoldToken } = req.body;
    
    // BOT DEFENSE: Require genuine appSecret key
    if (appSecret !== 'pickle_v2_app_secret_key_88') {
      const clientIp = getSafeClientIp(req);
      console.warn(`[BOT BLOCKED] Hold request without valid appSecret from IP ${clientIp}`);
      return res.status(403).json({ success: false, message: 'Forbidden: Bot protection triggered.' });
    }

    // BOT DEFENSE: Rate limit per IP (allow up to 40 holds per 2 minutes)
    const clientIp = getSafeClientIp(req);
    const now = Date.now();
    const userHolds = (holdRateLimitMap.get(clientIp) || []).filter(t => now - t < 120000);
    if (userHolds.length >= 40) {
      console.warn(`[RATE LIMIT EXCEEDED] IP ${clientIp} made ${userHolds.length} hold requests in 2 minutes.`);
      return res.status(429).json({ success: false, message: 'Too many hold attempts. Please wait 2 minutes.' });
    }
    userHolds.push(now);
    holdRateLimitMap.set(clientIp, userHolds);
    
    if (!preferredDate || !preferredTimes || !preferredTimes.length || !serviceType) {
      return res.status(400).json({ success: false, message: 'Missing required fields' });
    }

    // Prune expired holds first (older than 5 minutes) and release any previous hold from the same user session
    try {
      await pool.query("DELETE FROM pickle_appointment WHERE status = 'held' AND created_at < (NOW() AT TIME ZONE 'Asia/Manila') - INTERVAL '5 minutes'");
      if (previousHoldToken && typeof previousHoldToken === 'string' && previousHoldToken.trim().length > 0) {
        await pool.query("DELETE FROM pickle_appointment WHERE status = 'held' AND cancel_token = $1", [previousHoldToken.trim()]);
      }
    } catch (_) {}

    // Check for overlap for each time
    for (const time of preferredTimes) {
      const overlapCheck = await pool.query(
        `SELECT id FROM pickle_appointment
         WHERE preferred_date::date = $1::date
         AND preferred_time = $2
         AND (
           LOWER(TRIM(service_type)) = LOWER(TRIM($3))
        OR LOWER(REGEXP_REPLACE(service_type, '[^a-zA-Z0-9]', '', 'g')) = LOWER(REGEXP_REPLACE($3, '[^a-zA-Z0-9]', '', 'g'))
         )
         AND status != 'cancelled'
         AND (status != 'held' OR created_at >= (NOW() AT TIME ZONE 'Asia/Manila') - INTERVAL '5 minutes')`,
        [preferredDate, time, serviceType]
      );
      if (overlapCheck.rows.length > 0) {
        return res.status(409).json({ success: false, message: `Time slot ${time} is already booked or held.` });
      }
    }

    const holdToken = Math.random().toString(36).substring(2) + Date.now().toString(36);

    for (const time of preferredTimes) {
      const validEmail = (email && email.includes('@')) ? email.trim() : 'hold@picklebook-ph.com';
      await pool.query(
        `INSERT INTO pickle_appointment (
          preferred_date, preferred_time, service_type, email, status, cancel_token, 
          full_name, phone_number, payment_method, total_amount, created_at
        ) VALUES ($1, $2, $3, $4, 'held', $5, 'Temporary Hold', '', '', 0, (NOW() AT TIME ZONE 'Asia/Manila'))`,
        [preferredDate, time, serviceType, validEmail, holdToken]
      );
    }

    res.json({ success: true, holdToken });
  } catch (err) {
    console.error('Hold slot error:', err);
    res.status(500).json({ success: false, message: err.message || 'Server error holding slot', error: err.toString() });
  }
});

// Release a temporary slot hold when user clicks Back or exits booking screen
app.post('/api/appointments/release-hold', async (req, res) => {
  try {
    const { holdToken, holdTokens } = req.body;
    const tokens = [];
    if (holdToken && typeof holdToken === 'string' && holdToken.trim().length > 0) {
      tokens.push(holdToken.trim());
    }
    if (Array.isArray(holdTokens)) {
      for (const t of holdTokens) {
        if (t && typeof t === 'string' && t.trim().length > 0) {
          tokens.push(t.trim());
        }
      }
    }
    if (tokens.length === 0) {
      return res.status(400).json({ success: false, message: 'Missing holdToken' });
    }
    const result = await pool.query(
      "DELETE FROM pickle_appointment WHERE status = 'held' AND cancel_token = ANY($1::text[])",
      [tokens]
    );
    res.json({ success: true, releasedCount: result.rowCount || 0 });
  } catch (err) {
    console.error('Release hold error:', err);
    res.status(500).json({ success: false, message: 'Failed to release hold' });
  }
});

// Create a new appointment
app.post('/api/appointments', async (req, res) => {
  try {
    const {
      fullName,
      phoneNumber,
      email,
      serviceType,
      preferredDate,
      preferredTime,
      notes,
      specialistId,
      agentCode,
      pickupLocation,
      destinationLocation,
      pickupLat,
      pickupLng,
      destLat,
      destLng,
      totalAmount,
      paymentMethod,
      corporateAccountNumber,
      proofOfPayment,
      isOpenPlay,
      openPlayType,
      openPlayMaxPlayers,
      openPlayPrice,
      openPlayInstructions,
      openPlayPaymentDetails,
      isOpenChallenge,
      challengeType,
      hostTandemName,
      challengeDescription,
      holdToken
    } = req.body;

    // Validate required fields
    // Validate required fields and prevent bot spam with empty/whitespace names
    if (!fullName || typeof fullName !== 'string' || fullName.trim().length < 2) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid full name (minimum 2 characters)'
      });
    }

    if (!phoneNumber || typeof phoneNumber !== 'string' || phoneNumber.trim().length < 7) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid phone number'
      });
    }

    if (!email || !email.includes('@') || !serviceType || !preferredDate || !preferredTime) {
      return res.status(400).json({
        success: false,
        message: 'Please fill in all required fields'
      });
    }


    // Corporate Account Logic
    let corporateAccountId = null;
    if (paymentMethod === 'corporate' && corporateAccountNumber) {
      const corpResult = await pool.query(
        "SELECT id, balance, credit_limit, status FROM pickle_corporate_accounts WHERE UPPER(account_number) = UPPER($1)",
        [(corporateAccountNumber || '').trim()]
      );
      if (corpResult.rows.length === 0) {
        return res.status(400).json({ success: false, message: 'Corporate account not found' });
      }
      const account = corpResult.rows[0];
      if (account.status !== 'active') {
        return res.status(400).json({ success: false, message: 'Corporate account is inactive or suspended' });
      }
      const amount = parseFloat(totalAmount || 0);
      if (parseFloat(account.credit_limit) > 0 && (parseFloat(account.balance) + amount > parseFloat(account.credit_limit))) {
        return res.status(400).json({ success: false, message: 'Corporate account credit limit exceeded' });
      }
      corporateAccountId = account.id;
      // Update balance
      await pool.query('UPDATE pickle_corporate_accounts SET balance = balance + $1 WHERE id = $2', [amount, corporateAccountId]);
    }

    // Check for overlapping appointments (same date, time, and service type)
        // Prune expired holds first
    try {
      await pool.query("DELETE FROM pickle_appointment WHERE status = 'held' AND created_at < (NOW() AT TIME ZONE 'Asia/Manila') - INTERVAL '5 minutes'");
    } catch (_) {}

    let overlapQuery = `SELECT id FROM pickle_appointment
       WHERE preferred_date::date = $1::date
       AND preferred_time = $2
       AND (
         LOWER(TRIM(service_type)) = LOWER(TRIM($3))
        OR LOWER(REGEXP_REPLACE(service_type, '[^a-zA-Z0-9]', '', 'g')) = LOWER(REGEXP_REPLACE($3, '[^a-zA-Z0-9]', '', 'g'))
       )
       AND status != 'cancelled'
       AND (status != 'held' OR created_at >= (NOW() AT TIME ZONE 'Asia/Manila') - INTERVAL '5 minutes')`;
       
    let overlapParams = [preferredDate, preferredTime, serviceType];
    
    if (holdToken) {
        overlapQuery += ` AND cancel_token != $4`;
        overlapParams.push(holdToken);
    }
    
    const overlapCheck = await pool.query(overlapQuery, overlapParams);

    if (overlapCheck.rows.length > 0 && agentCode !== 'DISPATCHER') {
      return res.status(409).json({
        success: false,
        message: `Sorry, the time slot ${preferredTime} on ${preferredDate} is already booked. Please choose a different time.`
      });
    }

    // Re-verify the fare amount on the backend to prevent client-side manipulation
    let validatedAmount = parseFloat(totalAmount) || 0;
    try {
      const calculated = await getCalculatedFare({
        pickupLat,
        pickupLng,
        destLat,
        destLng,
        serviceType,
        distanceKm: req.body.distanceKm || (req.body.distance ? parseFloat(req.body.distance) : 0),
        routeId: req.body.routeId
      });
      if (calculated.fare !== null) {
        const taxRateSetting = getSetting('government_tax_rate', '12');
        const taxRate = parseFloat(taxRateSetting) || 0;
        validatedAmount = calculated.fare + (calculated.fare * (taxRate / 100));
      }
    } catch (pricingErr) {
      console.error('Backend pricing validation failed, falling back to request amount:', pricingErr);
    }

    // Generate a unique cancel token
    const cancelToken = Math.random().toString(36).substring(2) + Date.now().toString(36) + Math.random().toString(36).substring(2);

    // Insert into database
    const query = `
      INSERT INTO pickle_appointment (
        full_name, phone_number, email, service_type, preferred_date, 
        preferred_time, notes, cancel_token, specialist_id, agent_code, 
        pickup_location, destination_location,
        pickup_lat, pickup_lng, dest_lat, dest_lng,
        total_amount, corporate_account_id, payment_method, proof_of_payment,
        is_open_play, open_play_type, open_play_max_players, open_play_price,
        open_play_instructions, open_play_payment_details, status,
        is_open_challenge, challenge_type, host_tandem_name, challenge_description
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, 'pending', $27, $28, $29, $30)
      RETURNING *
    `;

    const values = [
      fullName, 
      phoneNumber, 
      email, 
      serviceType, 
      preferredDate, 
      preferredTime, 
      notes || '', 
      cancelToken, 
      specialistId === 'any' ? null : specialistId, 
      agentCode, 
      pickupLocation, 
      destinationLocation,
      pickupLat || null,
      pickupLng || null,
      destLat || null,
      destLng || null,
      validatedAmount,
      corporateAccountId,
      paymentMethod || 'cash',
      proofOfPayment || null,
      isOpenPlay === true,
      openPlayType || 'DOUBLES',
      openPlayMaxPlayers ? parseInt(openPlayMaxPlayers) : 4,
      openPlayPrice ? parseFloat(openPlayPrice) : 0.00,
      openPlayInstructions || null,
      openPlayPaymentDetails || null,
      isOpenChallenge === true,
      challengeType || 'singles',
      hostTandemName || null,
      challengeDescription || null
    ];
    const result = await pool.query(query, values);

    if (holdToken) {
       // Delete the held slot to prevent duplicates, since we just inserted the actual one
       await pool.query(
          `DELETE FROM pickle_appointment WHERE cancel_token = $1 AND preferred_time = $2 AND status = 'held'`, 
          [holdToken, preferredTime]
       );
    }

    // Send confirmation email and SMS (don't wait for it, don't fail if it fails)
    const appointment = result.rows[0];
    sendConfirmationEmail(appointment).catch(err => console.error('Email error:', err));

    // Automatically create a notification for the Court Owner
    try {
      const courtOwnerResult = await pool.query(
        `SELECT owner_email FROM pickle_courts WHERE LOWER(name) = LOWER($1) OR $1 ILIKE '%' || name || '%' OR name ILIKE '%' || $1 || '%' LIMIT 1`,
        [serviceType]
      );
      const ownerEmail = courtOwnerResult.rows.length > 0 ? courtOwnerResult.rows[0].owner_email : 'rodge1109@yahoo.com';

      // Automatically register/update Customer in Member Loyalty Directory & add loyalty stamp
      try {
        await pool.query(
          `INSERT INTO pickle_customer (owner_email, full_name, email, phone, is_member, stamp_count, total_bookings, updated_at)
           VALUES ($1, $2, LOWER($3), $4, false, 1, 1, CURRENT_TIMESTAMP)
           ON CONFLICT (owner_email, email) DO UPDATE
           SET full_name = EXCLUDED.full_name,
               phone = COALESCE(EXCLUDED.phone, pickle_customer.phone),
               stamp_count = CASE WHEN pickle_customer.stamp_count >= 9 THEN 0 ELSE pickle_customer.stamp_count + 1 END,
               total_bookings = pickle_customer.total_bookings + 1,
               updated_at = CURRENT_TIMESTAMP`,
          [ownerEmail.trim(), fullName.trim(), email.trim().toLowerCase(), phoneNumber ? phoneNumber.trim() : null]
        );
      } catch (custErr) {
        console.error('Error auto-registering customer loyalty:', custErr);
      }


      await pool.query(
        `INSERT INTO pickle_notifications (user_email, sender_email, title, message)
         VALUES ($1, $2, $3, $4)`,
        [
          ownerEmail,
          email,
          '🎾 New Court Booking!',
          `${fullName} booked ${serviceType} on ${preferredDate} at ${preferredTime}.`
        ]
      );
    } catch (notifErr) {
      console.error('Owner notification creation error:', notifErr);
    }

    // Send SMS confirmation
    const smsTpl = getSetting('sms_confirmation', 'Hi {name}, your appointment at {clinic_name} is confirmed for {date} at {time}. Ref#{ref}');
    const smsMessage = applyTemplate(smsTpl, makeVars(appointment));
    sendSMS(appointment.phone_number, smsMessage).catch(err => console.error('SMS error:', err));

    // Broadcast new_booking to all connected admin WebSocket clients
    wsBroadcast({
      type: 'new_booking',
      appointment: {
        id: appointment.id,
        full_name: appointment.full_name,
        service_type: appointment.service_type,
        preferred_date: appointment.preferred_date,
        preferred_time: appointment.preferred_time,
        status: appointment.status
      }
    });

    res.status(201).json({
      success: true,
      message: 'Appointment booked successfully! A confirmation email has been sent.',
      appointment: appointment
    });
    } catch (error) {
    console.error('Error creating appointment:', error);
    if (error.code === '23505' || (error.message && error.message.includes('uq_pickle_appointment_slot'))) {
      return res.status(409).json({
        success: false,
        message: 'Sorry, this time slot was just booked by another user. Please choose a different time.'
      });
    }
    const userMsg = (error.message && error.message.includes('Security Block:'))
      ? error.message.replace(/^error:\s*/i, '')
      : (error.message || 'Failed to book appointment. Please try again.');
    res.status(500).json({
      success: false,
      message: userMsg
    });
  }
});

// Get available time slots for a date
app.get('/api/available-slots', async (req, res) => {
  try {
    // Automatically prune expired holds older than 5 minutes so available slots are 100% real-time accurate
    try {
      await pool.query("DELETE FROM pickle_appointment WHERE status = 'held' AND created_at < (NOW() AT TIME ZONE 'Asia/Manila') - INTERVAL '5 minutes'");
    } catch (_) {}

    const { date, serviceType } = req.query;
    if (!date) {
      return res.status(400).json({
        success: false,
        message: 'Date is required'
      });
    }

    // Check if date is blocked (holiday/closed)
    const blockedCheck = await pool.query(
      'SELECT * FROM blocked_dates WHERE blocked_date = $1',
      [date]
    );

    if (blockedCheck.rows.length > 0) {
      return res.json({
        success: true,
        date,
        availableSlots: [],
        bookedSlots: [],
        blocked: true,
        blockReason: blockedCheck.rows[0].reason
      });
    }

    // All possible time slots (24 hours)
    const allSlots = [];
    for (let i = 0; i < 24; i++) {
        const h = i % 12 || 12;
        const ampm = i < 12 ? 'AM' : 'PM';
        allSlots.push(`${h}:00 ${ampm}`);
    }

    // Get booked slots for the date (using ::date casting for PostgreSQL timestamp compatibility)
    let queryParams = [date];
    let queryStr = `SELECT preferred_time, status, service_type, full_name FROM pickle_appointment 
      WHERE preferred_date::date = $1::date 
      AND status != 'cancelled'
      AND (status != 'held' OR created_at >= (NOW() AT TIME ZONE 'Asia/Manila') - INTERVAL '5 minutes')`;
    
    if (serviceType && serviceType.trim().length > 0) {
      const cleanServiceType = serviceType.trim();
      queryStr += ` AND (
        LOWER(TRIM(service_type)) = LOWER(TRIM($2))
        OR LOWER(REGEXP_REPLACE(service_type, '[^a-zA-Z0-9]', '', 'g')) = LOWER(REGEXP_REPLACE($2, '[^a-zA-Z0-9]', '', 'g'))
      )`;
      queryParams.push(cleanServiceType);
    }

    const bookedResult = await pool.query(queryStr, queryParams);

    // Fetch court operating hours if serviceType is provided
    let openTime = null;
    let closeTime = null;
    if (serviceType && serviceType.trim().length > 0) {
      try {
        const courtRes = await pool.query(
          `SELECT open_time, close_time FROM pickle_courts WHERE LOWER(TRIM(name)) = LOWER(TRIM($1)) OR LOWER(REGEXP_REPLACE(name, '[^a-zA-Z0-9]', '', 'g')) = LOWER(REGEXP_REPLACE($1, '[^a-zA-Z0-9]', '', 'g')) OR LOWER(TRIM(venue_name)) = LOWER(TRIM($1)) ORDER BY (LOWER(TRIM(name)) = LOWER(TRIM($1))) DESC LIMIT 1`,
          [serviceType.trim()]
        );
        if (courtRes.rows.length > 0) {
          openTime = courtRes.rows[0].open_time;
          closeTime = courtRes.rows[0].close_time;
        }
      } catch (courtErr) {
        console.error('Error fetching court hours:', courtErr.message);
      }
    }

    const parseHour = (str, fallback) => {
      if (!str) return fallback;
      let clean = str.toString().trim().toUpperCase();
      if (clean.includes('-')) clean = clean.split('-')[0].trim();
      if (clean.includes('—')) clean = clean.split('—')[0].trim();
      let isPm = clean.includes('PM');
      let isAm = clean.includes('AM');
      clean = clean.replace('AM', '').replace('PM', '').trim();
      if (clean.includes(':')) {
        const parts = clean.split(':');
        let h = parseInt(parts[0], 10);
        if (isNaN(h)) return fallback;
        if (isPm && h < 12) h += 12;
        if (isAm && h === 12) h = 0;
        return h;
      }
      let h = parseInt(clean, 10);
      if (isNaN(h)) return fallback;
      if (isPm && h < 12) h += 12;
      if (isAm && h === 12) h = 0;
      return h;
    };

    let openHour = parseHour(openTime, 0);
    let closeHour = parseHour(closeTime, 24);
    if (closeTime && closeTime.toString().includes(':')) {
      const parts = closeTime.toString().split(':');
      if (parts.length >= 2 && parseInt(parts[1], 10) > 0 && closeHour < 24) {
        closeHour += 1;
      }
    }
    if (closeHour === 0) closeHour = 24;

    const normalizeTime = (timeStr) => {
      if (!timeStr) return '';
      const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
      if (match) {
        const hour = parseInt(match[1], 10);
        return `${hour}:${match[2]} ${match[3].toUpperCase()}`;
      }
      return timeStr.trim();
    };

    const bookedSlots = bookedResult.rows
      .filter(row => row.status !== 'blocked')
      .map(row => normalizeTime(row.preferred_time));
    const blockedSlots = bookedResult.rows
      .filter(row => row.status === 'blocked')
      .map(row => normalizeTime(row.preferred_time));
    const offlineSlots = bookedResult.rows
      .filter(row => row.status === 'blocked' && (row.full_name || '').toLowerCase().includes('offline'))
      .map(row => normalizeTime(row.preferred_time));
    const maintenanceSlots = bookedResult.rows
      .filter(row => row.status === 'blocked' && !(row.full_name || '').toLowerCase().includes('offline'))
      .map(row => normalizeTime(row.preferred_time));
    const heldSlots = bookedResult.rows.filter(row => row.status === 'held').map(row => normalizeTime(row.preferred_time));
    const unavailableSlots = bookedResult.rows.map(row => normalizeTime(row.preferred_time));

    const availableSlots = allSlots.filter(slot => {
      if (unavailableSlots.includes(slot)) return false;
      const h = parseHour(slot, -1);
      if (h === -1) return true;
      if (openHour > 0 || closeHour < 24) {
        if (closeHour > openHour) {
          return h >= openHour && h < closeHour;
        } else if (closeHour < openHour) {
          return h >= openHour || h < closeHour;
        }
      }
      return true;
    });

    res.json({
      success: true,
      date,
      availableSlots,
      bookedSlots,
      heldSlots,
      blockedSlots,
      offlineSlots,
      maintenanceSlots,
      blocked: false
    });
  } catch (error) {
    console.error('Error fetching available slots:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch available slots'
    });
  }
});

// Get all appointments (for admin purposes)
app.get('/api/appointments', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT a.*, 
              a.preferred_date::text AS preferred_date,
              ca.account_number AS corporate_account_number FROM pickle_appointment a
       LEFT JOIN pickle_corporate_accounts ca ON a.corporate_account_id = ca.id
       ORDER BY a.preferred_date DESC, a.preferred_time DESC`
    );
    res.json({
      success: true,
      appointments: result.rows
    });
  } catch (error) {
    console.error('Error fetching appointments:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch appointments'
    });
  }
});

// Search appointments with filters (must be before /:id route)
app.get('/api/appointments/search', async (req, res) => {
  try {
    const { query, startDate, endDate, status } = req.query;

    let sql = `SELECT a.*, 
                 a.preferred_date::text AS preferred_date,
                 ca.account_number AS corporate_account_number FROM pickle_appointment a
      LEFT JOIN pickle_corporate_accounts ca ON a.corporate_account_id = ca.id
      WHERE 1=1`;
    const params = [];
    let paramIndex = 1;

    if (query) {
      sql += ` AND (
        LOWER(a.full_name) LIKE LOWER($${paramIndex}) OR
        a.phone_number LIKE $${paramIndex} OR
        LOWER(a.email) LIKE LOWER($${paramIndex})
      )`;
      params.push(`%${query}%`);
      paramIndex++;
    }

    if (startDate) {
      sql += ` AND a.preferred_date >= $${paramIndex}`;
      params.push(startDate);
      paramIndex++;
    }

    if (endDate) {
      sql += ` AND a.preferred_date <= $${paramIndex}`;
      params.push(endDate);
      paramIndex++;
    }

    if (status && status !== 'all') {
      sql += ` AND a.status = $${paramIndex}`;
      params.push(status);
      paramIndex++;
    }

    sql += ' ORDER BY a.preferred_date DESC, a.preferred_time DESC';

    const result = await pool.query(sql, params);

    res.json({
      success: true,
      appointments: result.rows,
      count: result.rows.length
    });
  } catch (error) {
    console.error('Search error:', error);
    res.status(500).json({
      success: false,
      message: 'Search failed'
    });
  }
});

// Get a single appointment by ID

// ==================== PUBLIC BOOKING CONFIRMATION & MATCH PASS ====================
app.get(['/b/:id', '/b', '/booking/view/:id', '/booking/view'], async (req, res) => {
  try {
    const bookingId = req.params.id || req.query.id;
    let appointment = null;
    let court = null;

    if (bookingId && !isNaN(bookingId)) {
      try {
        const aptRes = await pool.query('SELECT * FROM pickle_appointment WHERE id = $1', [bookingId]);
        if (aptRes.rows.length > 0) {
          appointment = aptRes.rows[0];
        }
      } catch (err) {
        console.error('Error fetching appointment for match pass:', err.message);
      }
    } else if (bookingId && typeof bookingId === 'string' && bookingId.length > 5) {
      try {
        const aptRes = await pool.query('SELECT * FROM pickle_appointment WHERE cancel_token = $1', [bookingId]);
        if (aptRes.rows.length > 0) {
          appointment = aptRes.rows[0];
        }
      } catch (err) {}
    }

    const id = appointment ? appointment.id : (bookingId || 'PB-PASS');
    const courtName = (appointment && appointment.service_type) 
      ? appointment.service_type 
      : (req.query.court || req.query.serviceType || 'Pickleball Court');
      
    const rawDate = (appointment && appointment.preferred_date) 
      ? appointment.preferred_date 
      : (req.query.date || new Date().toISOString().split('T')[0]);
      
    const timeSlot = (appointment && appointment.preferred_time) 
      ? appointment.preferred_time 
      : (req.query.time || req.query.timeSlot || 'Reserved Timeslot');
      
    const playerName = (appointment && appointment.full_name) 
      ? appointment.full_name 
      : (req.query.name || req.query.fullName || 'Pickleball Player');
      
    const rawAmount = (appointment && appointment.total_amount) 
      ? parseFloat(appointment.total_amount) 
      : parseFloat(req.query.price || req.query.total || 200);
      
    // Always include the ₱15 service charge if not already factored in
    const totalAmount = (rawAmount % 50 === 0 || !String(Math.round(rawAmount)).endsWith('15'))
      ? (rawAmount + 15.00)
      : rawAmount;
      
    const status = (appointment && appointment.status) 
      ? appointment.status.toUpperCase() 
      : (req.query.status ? req.query.status.toUpperCase() : 'CONFIRMED');

    if (appointment && appointment.specialist_id && !isNaN(appointment.specialist_id)) {
      try {
        const cRes = await pool.query('SELECT * FROM pickle_courts WHERE id = $1', [appointment.specialist_id]);
        if (cRes.rows.length > 0) court = cRes.rows[0];
      } catch (e) {}
    }
    if (!court && courtName) {
      try {
        const cRes = await pool.query('SELECT * FROM pickle_courts WHERE LOWER(name) = LOWER($1) OR LOWER(venue_name) = LOWER($1) LIMIT 1', [courtName]);
        if (cRes.rows.length > 0) court = cRes.rows[0];
      } catch (e) {}
    }

    const courtAddress = (court && (court.address || court.description)) 
      ? (court.address || court.description) 
      : (req.query.address || 'Cayang, Bogo City, Cebu');
      
    let displayDate = rawDate;
    let isoDatePart = '';
    try {
      const d = new Date(rawDate);
      if (!isNaN(d.getTime())) {
        const options = { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' };
        displayDate = d.toLocaleDateString('en-US', options);
        isoDatePart = d.toISOString().split('T')[0].replace(/-/g, '');
      }
    } catch (_) {}

    let gCalLink = '#';
    try {
      let startH = 9, startM = 0;
      const cleanTime = timeSlot.split('-')[0].trim();
      const parts = cleanTime.split(' ');
      if (parts.length >= 2) {
        const hm = parts[0].split(':');
        startH = parseInt(hm[0], 10);
        startM = hm[1] ? parseInt(hm[1], 10) : 0;
        const ampm = parts[1].toUpperCase();
        if (ampm === 'PM' && startH < 12) startH += 12;
        if (ampm === 'AM' && startH === 12) startH = 0;
      }
      const endH = (startH + 1) % 24;
      const pad = (n) => String(n).padStart(2, '0');
      const datePrefix = isoDatePart || new Date().toISOString().split('T')[0].replace(/-/g, '');
      const startIso = `${datePrefix}T${pad(startH)}${pad(startM)}00`;
      const endIso = `${datePrefix}T${pad(endH)}${pad(startM)}00`;
      gCalLink = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent('Pickleball Match: ' + courtName)}&dates=${startIso}/${endIso}&details=${encodeURIComponent('PickleBook Match Pass\\nCourt: ' + courtName + '\\nSchedule: ' + timeSlot + '\\nAddress: ' + courtAddress)}&location=${encodeURIComponent(courtAddress)}`;
    } catch (e) {
      gCalLink = '#';
    }

    const qrData = encodeURIComponent(`PICKLEBOOK:${id}:${courtName}:${displayDate}:${timeSlot}`);
    const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${qrData}&bgcolor=ffffff&color=0f5b2a&margin=0`;

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <title>PickleBook Match Pass - ${courtName}</title>
  <meta name="description" content="Pickleball Court Reservation: ${courtName} on ${displayDate} at ${timeSlot}">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Poppins', -apple-system, BlinkMacSystemFont, sans-serif;
      background: linear-gradient(180deg, #DCE9D5 0%, #F7F9F1 50%, #ECF3E9 100%);
      background-attachment: fixed;
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: flex-start;
      padding: 24px 16px 48px;
      color: #111827;
      -webkit-font-smoothing: antialiased;
    }
    .app-brand {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 20px;
      color: #0A0F0D;
      font-weight: 800;
      font-size: 20px;
      letter-spacing: -0.5px;
    }
    .app-brand span.tag {
      background: #1B4332;
      color: #A3E635;
      font-size: 11px;
      font-weight: 800;
      padding: 3px 10px;
      border-radius: 999px;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    .ticket-container {
      width: 100%;
      max-width: 420px;
      background: #FFFFFF;
      border-radius: 28px;
      overflow: hidden;
      box-shadow: 0 20px 45px -10px rgba(15, 46, 31, 0.18), 0 2px 10px rgba(0, 0, 0, 0.04);
      position: relative;
    }
    .ticket-top {
      background: linear-gradient(135deg, #0F5B2A 0%, #083819 100%);
      color: #FFFFFF;
      padding: 24px 24px 20px;
      position: relative;
    }
    .status-badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: rgba(163, 230, 53, 0.2);
      border: 1px solid rgba(163, 230, 53, 0.4);
      color: #A3E635;
      font-size: 12px;
      font-weight: 700;
      padding: 4px 12px;
      border-radius: 999px;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      margin-bottom: 12px;
    }
    .status-dot {
      width: 7px;
      height: 7px;
      background: #A3E635;
      border-radius: 50%;
      box-shadow: 0 0 8px #A3E635;
      animation: pulse 2s infinite;
    }
    @keyframes pulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.4; transform: scale(0.85); }
    }
    .venue-title {
      font-size: 22px;
      font-weight: 800;
      line-height: 1.2;
      color: #FFFFFF;
      margin-bottom: 4px;
    }
    .venue-location {
      font-size: 13px;
      color: rgba(255, 255, 255, 0.7);
      font-weight: 400;
    }
    .perforations {
      position: relative;
      height: 24px;
      background: #FFFFFF;
      display: flex;
      align-items: center;
      overflow: hidden;
    }
    .perforations::before, .perforations::after {
      content: '';
      position: absolute;
      top: 50%;
      transform: translateY(-50%);
      width: 24px;
      height: 24px;
      background: linear-gradient(180deg, #DCE9D5 0%, #F7F9F1 50%, #ECF3E9 100%) fixed;
      border-radius: 50%;
      box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.1);
      z-index: 2;
    }
    .perforations::before { left: -12px; }
    .perforations::after { right: -12px; }
    .dashed-line {
      width: 100%;
      margin: 0 16px;
      border-top: 2px dashed #E5E7EB;
    }
    .ticket-body {
      padding: 12px 24px 28px;
    }
    .highlight-box {
      background: #F4FBF7;
      border: 1.5px solid #D1FAE5;
      border-radius: 18px;
      padding: 16px 18px;
      margin-bottom: 20px;
    }
    .highlight-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 12px;
    }
    .highlight-row:last-child {
      margin-bottom: 0;
      padding-top: 10px;
      border-top: 1px dashed #A7F3D0;
    }
    .hl-label {
      font-size: 11px;
      font-weight: 700;
      color: #065F46;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    .hl-val-date {
      font-size: 16px;
      font-weight: 800;
      color: #0F5B2A;
    }
    .hl-val-time {
      font-size: 18px;
      font-weight: 900;
      color: #111827;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .time-badge {
      background: #0F5B2A;
      color: #A3E635;
      font-size: 10px;
      font-weight: 800;
      padding: 2px 8px;
      border-radius: 6px;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 14px;
      margin-bottom: 22px;
    }
    .meta-item {
      display: flex;
      flex-direction: column;
    }
    .meta-item span.title {
      font-size: 11px;
      color: #6B7280;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.3px;
      margin-bottom: 2px;
    }
    .meta-item span.value {
      font-size: 14px;
      color: #111827;
      font-weight: 700;
    }
    .qr-section {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      padding: 16px;
      background: #F9FAFB;
      border-radius: 16px;
      margin-bottom: 22px;
    }
    .qr-img {
      width: 140px;
      height: 140px;
      border-radius: 12px;
      border: 1px solid #E5E7EB;
      background: #FFFFFF;
      padding: 8px;
      margin-bottom: 8px;
    }
    .qr-caption {
      font-size: 11px;
      color: #6B7280;
      font-weight: 500;
    }
    .btn-group {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .btn-calendar {
      width: 100%;
      background: #F3F4F6;
      color: #111827;
      border: 1px solid #E5E7EB;
      padding: 13px;
      border-radius: 14px;
      font-size: 13px;
      font-weight: 700;
      font-family: inherit;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      cursor: pointer;
      text-decoration: none;
      transition: all 0.2s ease;
    }
    .btn-calendar:hover {
      background: #E5E7EB;
    }
    .btn-share {
      width: 100%;
      background: #A3E635;
      color: #0E221B;
      border: none;
      padding: 14px;
      border-radius: 14px;
      font-size: 14px;
      font-weight: 800;
      font-family: inherit;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      cursor: pointer;
      text-decoration: none;
    }
    .btn-share:hover {
      background: #90d324;
    }
    .toast {
      position: fixed;
      bottom: 24px;
      left: 50%;
      transform: translateX(-50%) translateY(100px);
      background: #111827;
      color: #FFFFFF;
      padding: 10px 20px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      opacity: 0;
      transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);
      z-index: 999;
      pointer-events: none;
      box-shadow: 0 10px 25px rgba(0,0,0,0.3);
    }
    .toast.show {
      transform: translateX(-50%) translateY(0);
      opacity: 1;
    }
  </style>
</head>
<body>

  <div class="app-brand">
    <span>🎾 PickleBook</span>
    <span class="tag">Match Pass</span>
  </div>

  <div class="ticket-container">
    <div class="ticket-top">
      <div class="status-badge">
        <span class="status-dot"></span>
        <span>${status}</span>
      </div>
      <h1 class="venue-title">${courtName}</h1>
      <p class="venue-location">📍 ${courtAddress}</p>
    </div>

    <div class="perforations">
      <div class="dashed-line"></div>
    </div>

    <div class="ticket-body">
      <div class="highlight-box">
        <div class="highlight-row">
          <div>
            <div class="hl-label">Reserved Date</div>
            <div class="hl-val-date">📅 ${displayDate}</div>
          </div>
        </div>
        <div class="highlight-row">
          <div>
            <div class="hl-label">Schedule & Time Slot</div>
            <div class="hl-val-time">
              <span>⏰ ${timeSlot}</span>
            </div>
          </div>
          <span class="time-badge">Confirmed</span>
        </div>
      </div>

      <div class="meta-grid">
        <div class="meta-item">
          <span class="title">Player / Host</span>
          <span class="value">${playerName}</span>
        </div>
        <div class="meta-item">
          <span class="title">Booking Ref</span>
          <span class="value">#PB-${id}</span>
        </div>
        <div class="meta-item">
          <span class="title">Total Paid</span>
          <span class="value" style="color: #0F5B2A;">₱${parseFloat(totalAmount).toFixed(2)}</span>
        </div>
        <div class="meta-item">
          <span class="title">Check-in</span>
          <span class="value">Show at Court</span>
        </div>
      </div>

      <div class="qr-section">
        <img src="${qrUrl}" alt="Check-in QR Code" class="qr-img">
        <div class="qr-caption">Scan at court gate for contactless check-in</div>
      </div>

      <div class="btn-group">
        <button class="btn-share" onclick="sharePass()">
          <svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z"></path></svg>
          Share Pass with Group / Buddies
        </button>

        <a href="${gCalLink}" target="_blank" rel="noopener" class="btn-calendar">
          <svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"></path></svg>
          Add to Google Calendar
        </a>

        <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(courtName + ' ' + courtAddress)}" target="_blank" rel="noopener" class="btn-calendar">
          <svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"></path><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"></path></svg>
          Open Location in Maps
        </a>
      </div>
    </div>
  </div>

  <div id="toast" class="toast">Link copied to clipboard!</div>

  <script>
    function sharePass() {
      const shareData = {
        title: 'Pickleball Match Pass: ${courtName}',
        text: 'Court Reserved! Playing at ${courtName} on ${displayDate} at ${timeSlot}. View schedule & pass:',
        url: window.location.href
      };

      if (navigator.share) {
        navigator.share(shareData).catch(() => copyLink());
      } else {
        copyLink();
      }
    }

    function copyLink() {
      navigator.clipboard.writeText(window.location.href).then(() => {
        showToast('Booking link copied to clipboard!');
      }).catch(() => {
        showToast('Link ready to share!');
      });
    }

    function showToast(msg) {
      const t = document.getElementById('toast');
      t.innerText = msg;
      t.classList.add('show');
      setTimeout(() => t.classList.remove('show'), 2500);
    }
  </script>
</body>
</html>`;

    res.setHeader('Content-Type', 'text/html');
    res.send(html);
  } catch (error) {
    console.error('Error rendering booking confirmation page:', error);
    res.status(500).send('<h1>Unable to load booking details</h1><p>' + error.message + '</p>');
  }
});


app.get('/api/appointments/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(`
      SELECT a.*, 
             r.current_lat as rider_lat, 
             r.current_lng as rider_lng, 
             r.name as rider_name, 
             r.plate_number,
             r.phone as rider_phone FROM pickle_appointment a
      LEFT JOIN riders r ON a.rider_id = r.id
      WHERE a.id = $1
    `, [id]);

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Appointment not found'
      });
    }

    res.json({
      success: true,
      appointment: result.rows[0]
    });
  } catch (error) {
    console.error('Error fetching appointment:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch appointment'
    });
  }
});

// Update appointment status
app.patch('/api/appointments/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { status, transport_status } = req.body;

    let query = 'UPDATE pickle_appointment SET status = $1, updated_at = CURRENT_TIMESTAMP';
    const params = [status, id];

    if (transport_status) {
      query += ', transport_status = $3';
      params.push(transport_status);
    } else if (status === 'completed' || status === 'cancelled') {
      // Auto-sync transport_status when main status is finalized
      query += ', transport_status = $1';
    }

    query += ' WHERE id = $2 RETURNING *';

    const result = await pool.query(query, params);

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Appointment not found'
      });
    }

    res.json({
      success: true,
      message: 'Appointment updated successfully',
      appointment: result.rows[0]
    });
  } catch (error) {
    console.error('Error updating appointment:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update appointment'
    });
  }
});


// Get all corporate accounts
app.get('/api/corporate-accounts', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM pickle_corporate_accounts ORDER BY company_name ASC');
    res.json({ success: true, accounts: rows });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch corporate accounts' });
  }
});

// Create corporate account
app.post('/api/corporate-accounts', async (req, res) => {
  try {
    const { account_number, company_name, contact_person, contact_email, contact_phone, credit_limit } = req.body;
    const { rows } = await pool.query(
      `INSERT INTO pickle_corporate_accounts (account_number, company_name, contact_person, contact_email, contact_phone, credit_limit)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [account_number, company_name, contact_person, contact_email, contact_phone, credit_limit || 0]
    );
    res.json({ success: true, account: rows[0] });
  } catch (error) {
    if (error.code === '23505') return res.status(400).json({ success: false, message: 'Account number already exists' });
    res.status(500).json({ success: false, message: 'Failed to create corporate account' });
  }
});

// Update corporate account
app.put('/api/corporate-accounts/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { company_name, contact_person, contact_email, contact_phone, credit_limit, balance, status } = req.body;
    
    const { rows } = await pool.query(
      `UPDATE pickle_corporate_accounts SET company_name = COALESCE($1, company_name),
           contact_person = COALESCE($2, contact_person),
           contact_email = COALESCE($3, contact_email),
           contact_phone = COALESCE($4, contact_phone),
           credit_limit = COALESCE($5, credit_limit),
           balance = COALESCE($6, balance),
           status = COALESCE($7, status)
       WHERE id = $8 RETURNING *`,
      [company_name, contact_person, contact_email, contact_phone, credit_limit, balance, status, id]
    );
    res.json({ success: true, account: rows[0] });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to update corporate account' });
  }
});

// Delete corporate account
app.delete('/api/corporate-accounts/:id', async (req, res) => {
  try {
    // Remove references to prevent foreign key constraint violations
    await pool.query(' FROM pickle_appointment SET corporate_account_id = NULL WHERE corporate_account_id = $1', [req.params.id]).catch(() => {});
    await pool.query('DELETE FROM corporate_payments WHERE account_id = $1', [req.params.id]).catch(() => {});
    await pool.query('DELETE FROM corporate_invoices WHERE account_id = $1', [req.params.id]).catch(() => {});
    await pool.query('DELETE FROM corporate_ledger WHERE account_id = $1', [req.params.id]).catch(() => {});
    
    await pool.query('DELETE FROM pickle_corporate_accounts WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (error) {
    console.error('Delete corporate account error:', error);
    res.status(500).json({ success: false, message: 'Failed to delete corporate account' });
  }
});

// Get appointments for a specific corporate account (for billing)
app.get('/api/corporate-accounts/:id/appointments', async (req, res) => {
  try {
    const { id } = req.params;
    const { rows } = await pool.query(
      'SELECT * FROM pickle_appointment WHERE corporate_account_id = $1 ORDER BY preferred_date DESC',
      [id]
    );
    res.json({ success: true, appointments: rows });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed to fetch appointments' });
  }
});

// ==================== ADMIN AUTHENTICATION ====================

// Staff login
app.post('/api/staff/login', async (req, res) => {
  try {
    let { username='', password='' } = req.body; username = username.trim(); password = password.trim();
    const result = await pool.query('SELECT * FROM queue_staff WHERE username = $1 AND is_active = true', [username]);
    if (result.rows.length === 0) {
      return res.status(401).json({ success: false, message: 'Invalid username or password' });
    }
    const staff = result.rows[0];
    const isMatch = await bcrypt.compare(password, staff.password);
    if (isMatch) {
      res.json({ success: true, message: 'Login successful', staff: { id: staff.id, name: staff.name, username: staff.username } });
    } else {
      res.status(401).json({ success: false, message: 'Invalid username or password' });
    }
  } catch (error) {
    console.error('Staff login error:', error);
    res.status(500).json({ success: false, message: 'Login failed' });
  }
});

app.get('/api/admin/staff', async (req, res) => {
  try {
    const result = await pool.query('SELECT id, username, name, role, is_active, created_at FROM queue_staff ORDER BY name ASC');
    res.json({ success: true, staff: result.rows });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed' });
  }
});

app.post('/api/admin/staff', async (req, res) => {
  try {
    const { username, password, name } = req.body;
    const hash = await bcrypt.hash(password, 10);
    const result = await pool.query('INSERT INTO queue_staff (username, password, name) VALUES ($1, $2, $3) RETURNING id, username, name, role', [username, hash, name]);
    res.json({ success: true, staff: result.rows[0] });
  } catch (error) {
    if (error.code === '23505') return res.status(400).json({ success: false, message: 'Username already exists' });
    res.status(500).json({ success: false, message: 'Failed' });
  }
});

app.delete('/api/admin/staff/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM queue_staff WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Failed' });
  }
});

// Admin login
app.post('/api/admin/login', async (req, res) => {
  try {
    const { username = '', password = '' } = req.body || {};
    
    // TEMPORARY EASY LOGIN FOR CONFIGURATION
    if ((username.toLowerCase() === 'admin' && password === 'admin') || 
        (username.toLowerCase() === 'admin' && password === 'clinic2024')) {
      
      const token = Math.random().toString(36).substring(2) + Date.now().toString(36);
      sessions.set(token, { username: 'admin', loginTime: new Date() });

      return res.json({
        success: true,
        message: 'Login successful',
        token
      });
    } else {
      return res.status(401).json({
        success: false,
        message: 'Invalid username or password'
      });
    }
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// Verify admin token
app.get('/api/admin/verify', (req, res) => {
  const token = req.headers.authorization?.replace('Bearer ', '');

  if (token && sessions.has(token)) {
    res.json({ success: true, valid: true });
  } else {
    res.status(401).json({ success: false, valid: false });
  }
});

// Admin logout
app.post('/api/admin/logout', (req, res) => {
  const token = req.headers.authorization?.replace('Bearer ', '');

  if (token) {
    sessions.delete(token);
  }

  res.json({ success: true, message: 'Logged out successfully' });
});

// ==================== PATIENT SELF-SERVICE ====================

// Look up appointment by email and reference ID
app.post('/api/patient/lookup', async (req, res) => {
  try {
    const { email, referenceId } = req.body;

    if (!email || !referenceId) {
      return res.status(400).json({
        success: false,
        message: 'Email and Reference ID are required'
      });
    }

    const result = await pool.query(
      `SELECT id, full_name, phone_number, email, service_type, preferred_date, preferred_time, notes, status, cancel_token, created_at FROM pickle_appointment
       WHERE LOWER(email) = LOWER($1) AND id = $2`,
      [email, referenceId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Appointment not found. Please check your email and reference ID.'
      });
    }

    res.json({
      success: true,
      appointment: result.rows[0]
    });
  } catch (error) {
    console.error('Lookup error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to look up appointment'
    });
  }
});

// Get appointment by cancel token (for email link)
app.get('/api/patient/appointment/:token', async (req, res) => {
  try {
    const { token } = req.params;

    const result = await pool.query(
      `SELECT id, full_name, phone_number, email, service_type, preferred_date, preferred_time, notes, status, cancel_token, created_at FROM pickle_appointment
       WHERE cancel_token = $1`,
      [token]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Appointment not found or link has expired'
      });
    }

    res.json({
      success: true,
      appointment: result.rows[0]
    });
  } catch (error) {
    console.error('Token lookup error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch appointment'
    });
  }
});

// Patient cancels their own appointment
app.post('/api/patient/cancel', async (req, res) => {
  try {
    const { cancelToken, reason } = req.body;

    if (!cancelToken) {
      return res.status(400).json({
        success: false,
        message: 'Invalid cancellation request'
      });
    }

    // Get the appointment
    const appointment = await pool.query(
      'SELECT * FROM pickle_appointment WHERE cancel_token = $1',
      [cancelToken]
    );

    if (appointment.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Appointment not found'
      });
    }

    const apt = appointment.rows[0];

    // Check if already cancelled
    if (apt.status === 'cancelled') {
      return res.status(400).json({
        success: false,
        message: 'This appointment has already been cancelled'
      });
    }

    // Check if appointment is in the past
    const appointmentDate = new Date(apt.preferred_date);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    if (appointmentDate < today) {
      return res.status(400).json({
        success: false,
        message: 'Cannot cancel past appointments'
      });
    }

    // Cancel the appointment
    await pool.query(
      `UPDATE pickle_appointment SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP, cancellation_reason = $1
       WHERE cancel_token = $2`,
      [reason || 'Cancelled by patient', cancelToken]
    );

    // Send cancellation confirmation email
    sendCancellationEmail(apt).catch(err => console.error('Cancellation email error:', err));

    res.json({
      success: true,
      message: 'Appointment cancelled successfully'
    });
  } catch (error) {
    console.error('Cancel error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to cancel appointment'
    });
  }
});

// Function to send cancellation confirmation email
const sendCancellationEmail = async (appointment) => {
  const vars = makeVars(appointment);
  await transporter.sendMail({
    from: process.env.EMAIL_USER,
    to: appointment.email,
    subject: applyTemplate(getSetting('email_cancellation_subject', 'Appointment Cancelled - {clinic_name}'), vars),
    html:    applyTemplate(getSetting('email_cancellation_body',    DEFAULT_CANCELLATION_HTML), vars),
  });
  console.log('Cancellation email sent to:', appointment.email);
};

// ==================== SEARCH & FILTER ====================
// (Moved to before /api/appointments/:id route)

// ==================== RESCHEDULE APPOINTMENT ====================

// Reschedule an appointment
app.put('/api/appointments/:id/reschedule', async (req, res) => {
  try {
    const { id } = req.params;
    const { preferredDate, preferredTime } = req.body;

    if (!preferredDate || !preferredTime) {
      return res.status(400).json({
        success: false,
        message: 'New date and time are required'
      });
    }

    // Check if the new slot is available
    const overlapCheck = await pool.query(
      `SELECT * FROM pickle_appointment
       WHERE preferred_date = $1
       AND preferred_time = $2
       AND status != 'cancelled'
       AND id != $3`,
      [preferredDate, preferredTime, id]
    );

    if (overlapCheck.rows.length > 0) {
      return res.status(409).json({
        success: false,
        message: 'The selected time slot is not available'
      });
    }

    // Get the old appointment details for email
    const oldAppointment = await pool.query(
      'SELECT * FROM pickle_appointment WHERE id = $1',
      [id]
    );

    if (oldAppointment.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Appointment not found'
      });
    }

    // Update the appointment
    const result = await pool.query(
      `UPDATE pickle_appointment SET preferred_date = $1, preferred_time = $2, updated_at = CURRENT_TIMESTAMP
       WHERE id = $3
       RETURNING *`,
      [preferredDate, preferredTime, id]
    );

    // Send reschedule confirmation email
    const appointment = result.rows[0];
    sendRescheduleEmail(appointment, oldAppointment.rows[0]).catch(err =>
      console.error('Reschedule email error:', err)
    );

    res.json({
      success: true,
      message: 'Appointment rescheduled successfully',
      appointment
    });
  } catch (error) {
    console.error('Reschedule error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to reschedule appointment'
    });
  }
});

// Function to send reschedule email
const sendRescheduleEmail = async (newAppointment, oldAppointment) => {
  const vars = { ...makeVars(newAppointment), old_date: oldAppointment.preferred_date, old_time: oldAppointment.preferred_time };
  await transporter.sendMail({
    from: process.env.EMAIL_USER,
    to: newAppointment.email,
    subject: applyTemplate(getSetting('email_reschedule_subject', 'Appointment Rescheduled - {clinic_name}'), vars),
    html:    applyTemplate(getSetting('email_reschedule_body',    DEFAULT_RESCHEDULE_HTML), vars),
  });
  console.log('Reschedule email sent to:', newAppointment.email);
};

// ==================== REMINDER EMAILS ====================

// Function to send reminder email
const sendReminderEmail = async (appointment) => {
  const vars = makeVars(appointment);
  await transporter.sendMail({
    from: process.env.EMAIL_USER,
    to: appointment.email,
    subject: applyTemplate(getSetting('email_reminder_subject', 'Appointment Reminder - Tomorrow at {clinic_name}'), vars),
    html:    applyTemplate(getSetting('email_reminder_body',    DEFAULT_REMINDER_HTML), vars),
  });
  console.log('Reminder email sent to:', appointment.email);
};

// Check and send reminder emails (runs every hour)
const checkAndSendReminders = async () => {
  try {
    // Get tomorrow's date
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowStr = tomorrow.toISOString().split('T')[0];

    // Find appointments for tomorrow that haven't been reminded
    const result = await pool.query(
      `SELECT * FROM pickle_appointment
       WHERE preferred_date = $1
       AND status IN ('pending', 'confirmed')
       AND (reminder_sent IS NULL OR reminder_sent = false)`,
      [tomorrowStr]
    );

    for (const appointment of result.rows) {
      try {
        await sendReminderEmail(appointment);
        // Mark as reminded
        await pool.query(
          'UPDATE pickle_appointment SET reminder_sent = true WHERE id = $1',
          [appointment.id]
        );
      } catch (err) {
        console.error(`Failed to send reminder to ${appointment.email}:`, err);
      }
    }

    if (result.rows.length > 0) {
      console.log(`Sent ${result.rows.length} reminder emails`);
    }
  } catch (error) {
    console.error('Reminder check error:', error);
  }
};

// Run reminder check every hour
setInterval(checkAndSendReminders, 60 * 60 * 1000);

// Also run once on server start
setTimeout(checkAndSendReminders, 5000);

// ==================== BLOCKED DATES / HOLIDAYS ====================

// Get all blocked dates
app.get('/api/blocked-dates', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM blocked_dates ORDER BY blocked_date ASC'
    );
    res.json({ success: true, blockedDates: result.rows });
  } catch (error) {
    console.error('Error fetching blocked dates:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch blocked dates' });
  }
});

// Add a blocked date
app.post('/api/blocked-dates', async (req, res) => {
  try {
    const { blockedDate, reason } = req.body;

    if (!blockedDate) {
      return res.status(400).json({ success: false, message: 'Date is required' });
    }

    const result = await pool.query(
      'INSERT INTO blocked_dates (blocked_date, reason) VALUES ($1, $2) RETURNING *',
      [blockedDate, reason || 'Holiday/Clinic Closed']
    );

    res.status(201).json({ success: true, blockedDate: result.rows[0] });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ success: false, message: 'This date is already blocked' });
    }
    console.error('Error adding blocked date:', error);
    res.status(500).json({ success: false, message: 'Failed to add blocked date' });
  }
});

// Delete a blocked date
app.delete('/api/blocked-dates/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await pool.query('DELETE FROM blocked_dates WHERE id = $1', [id]);
    res.json({ success: true, message: 'Blocked date removed' });
  } catch (error) {
    console.error('Error deleting blocked date:', error);
    res.status(500).json({ success: false, message: 'Failed to delete blocked date' });
  }
});

// ==================== DOCTORS MANAGEMENT ====================

// Get all doctors
app.get('/api/doctors', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM doctors ORDER BY name ASC'
    );
    res.json({ success: true, doctors: result.rows });
  } catch (error) {
    console.error('Error fetching doctors:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch doctors' });
  }
});

// Add a doctor
app.post('/api/doctors', async (req, res) => {
  try {
    const { name, specialization, color } = req.body;

    if (!name) {
      return res.status(400).json({ success: false, message: 'Doctor name is required' });
    }

    const result = await pool.query(
      'INSERT INTO doctors (name, specialization, color) VALUES ($1, $2, $3) RETURNING *',
      [name, specialization || 'General Practice', color || '#3B82F6']
    );

    res.status(201).json({ success: true, doctor: result.rows[0] });
  } catch (error) {
    console.error('Error adding doctor:', error);
    res.status(500).json({ success: false, message: 'Failed to add doctor' });
  }
});

// Update a doctor
app.put('/api/doctors/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { name, specialization, color, active } = req.body;

    const result = await pool.query(
      `UPDATE doctors SET name = COALESCE($1, name), specialization = COALESCE($2, specialization),
       color = COALESCE($3, color), active = COALESCE($4, active), updated_at = CURRENT_TIMESTAMP
       WHERE id = $5 RETURNING *`,
      [name, specialization, color, active, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Doctor not found' });
    }

    res.json({ success: true, doctor: result.rows[0] });
  } catch (error) {
    console.error('Error updating doctor:', error);
    res.status(500).json({ success: false, message: 'Failed to update doctor' });
  }
});

// Delete a doctor
app.delete('/api/doctors/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await pool.query('DELETE FROM doctors WHERE id = $1', [id]);
    res.json({ success: true, message: 'Doctor deleted' });
  } catch (error) {
    console.error('Error deleting doctor:', error);
    res.status(500).json({ success: false, message: 'Failed to delete doctor' });
  }
});

// ==================== SERVICES WITH DURATION ====================

// Get all services

// ==================== SUPER ADMIN ALL BOOKINGS ROUTE ====================
app.get('/api/admin/all-bookings', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT 
        a.id, 
        a.full_name as player_name,
        a.full_name,
        a.phone_number,
        a.email as user_email,
        a.service_type,
        a.preferred_date, 
        a.preferred_date as appointment_date,
        a.preferred_time, 
        a.preferred_time as appointment_time,
        a.total_amount, 
        a.status,
        a.payment_method,
        a.is_open_play,
        a.created_at,
        CASE WHEN a.proof_of_payment IS NOT NULL AND LENGTH(a.proof_of_payment) > 1000 THEN CASE WHEN a.proof_of_payment LIKE 'REF:%|%' THEN TRIM(SPLIT_PART(a.proof_of_payment, '|', 1)) ELSE NULL END ELSE a.proof_of_payment END as proof_of_payment,
        a.agent_code,
        a.specialist_id,
        COALESCE(c.name, a.service_type) as court_name,
        COALESCE(c.venue_name, '') as venue_name,
        COALESCE(c.owner_email, 'rodge1109@yahoo.com') as owner_email
      FROM pickle_appointment a
      LEFT JOIN pickle_courts c ON (LOWER(TRIM(a.service_type)) = LOWER(TRIM(c.name)) OR a.specialist_id = c.id)
      WHERE a.status NOT IN ('cancelled', 'blocked', 'held') AND LOWER(TRIM(COALESCE(a.full_name, ''))) != 'temporary hold'
      ORDER BY a.id DESC;
    `);
    res.json({ success: true, bookings: result.rows });
  } catch (err) {
    console.error('Error fetching admin all-bookings:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

app.get('/api/services', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM services WHERE active = true ORDER BY name ASC'
    );
    res.json({ success: true, services: result.rows });
  } catch (error) {
    console.error('Error fetching services:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch services' });
  }
});

// Add a service
app.post('/api/services', async (req, res) => {
  try {
    const { name, duration, price, description } = req.body;

    if (!name) {
      return res.status(400).json({ success: false, message: 'Service name is required' });
    }

    const result = await pool.query(
      'INSERT INTO services (name, duration, price, description) VALUES ($1, $2, $3, $4) RETURNING *',
      [name, duration || 30, price || 0, description || '']
    );

    res.status(201).json({ success: true, service: result.rows[0] });
  } catch (error) {
    console.error('Error adding service:', error);
    res.status(500).json({ success: false, message: 'Failed to add service' });
  }
});

// Update a service
app.put('/api/services/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { name, duration, price, description, active } = req.body;

    const result = await pool.query(
      `UPDATE services SET name = COALESCE($1, name), duration = COALESCE($2, duration),
       price = COALESCE($3, price), description = COALESCE($4, description),
       active = COALESCE($5, active), updated_at = CURRENT_TIMESTAMP
       WHERE id = $6 RETURNING *`,
      [name, duration, price, description, active, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Service not found' });
    }

    res.json({ success: true, service: result.rows[0] });
  } catch (error) {
    console.error('Error updating service:', error);
    res.status(500).json({ success: false, message: 'Failed to update service' });
  }
});

// Delete a service
app.delete('/api/services/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await pool.query('UPDATE services SET active = false WHERE id = $1', [id]);
    res.json({ success: true, message: 'Service deactivated' });
  } catch (error) {
    console.error('Error deleting service:', error);
    res.status(500).json({ success: false, message: 'Failed to delete service' });
  }
});

// ==================== REPORTS & ANALYTICS ====================


// Get CSM Analytics
app.get('/api/reports/csm', async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    let dateFilter = '';
    const params = [];
    if (startDate && endDate) {
      dateFilter = 'WHERE DATE(submitted_at) BETWEEN $1 AND $2';
      params.push(startDate, endDate);
    } else if (startDate) {
      dateFilter = 'WHERE DATE(submitted_at) >= $1';
      params.push(startDate);
    } else if (endDate) {
      dateFilter = 'WHERE DATE(submitted_at) <= $1';
      params.push(endDate);
    }

    const totalRes = await pool.query(`SELECT COUNT(*) as total FROM survey ${dateFilter}`, params);
    const total = parseInt(totalRes.rows[0].total) || 0;

    let csat = 0, nps = 0, sqdAverages = {};
    if (total > 0) {
      // CSAT: Rating 4 and 5
      const csatRes = await pool.query(`SELECT COUNT(*) as count FROM survey ${dateFilter ? dateFilter + ' AND' : 'WHERE'} sqd0 >= 4`, params);
      csat = Math.round((parseInt(csatRes.rows[0].count) / total) * 100);

      // NPS: Promoters (5) - Detractors (1-3)
      const promoters = await pool.query(`SELECT COUNT(*) as count FROM survey ${dateFilter ? dateFilter + ' AND' : 'WHERE'} sqd0 = 5`, params);
      const detractors = await pool.query(`SELECT COUNT(*) as count FROM survey ${dateFilter ? dateFilter + ' AND' : 'WHERE'} sqd0 <= 3`, params);
      nps = Math.round(((parseInt(promoters.rows[0].count) - parseInt(detractors.rows[0].count)) / total) * 100);

      const avgRes = await pool.query(`SELECT 
        AVG(sqd1) as sqd1, AVG(sqd2) as sqd2, AVG(sqd3) as sqd3, AVG(sqd4) as sqd4,
        AVG(sqd5) as sqd5, AVG(sqd6) as sqd6, AVG(sqd7) as sqd7, AVG(sqd8) as sqd8 
        FROM survey ${dateFilter}`, params);
      
      const row = avgRes.rows[0];
      sqdAverages = {
        "Responsiveness": parseFloat(row.sqd1||0).toFixed(2),
        "Reliability": parseFloat(row.sqd2||0).toFixed(2),
        "Access & Facilities": parseFloat(row.sqd3||0).toFixed(2),
        "Communication": parseFloat(row.sqd4||0).toFixed(2),
        "Costs": parseFloat(row.sqd5||0).toFixed(2),
        "Integrity": parseFloat(row.sqd6||0).toFixed(2),
        "Assurance": parseFloat(row.sqd7||0).toFixed(2),
        "Outcome": parseFloat(row.sqd8||0).toFixed(2)
      };
    }

    res.json({ success: true, csat, nps, total, sqdAverages });
  } catch (error) {
    console.error('CSM Report error:', error);
    res.status(500).json({ success: false, message: 'Failed to generate CSM analytics' });
  }
});


// Get CSM Analytics
app.get('/api/reports/csm', async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    let dateFilter = '';
    const params = [];
    if (startDate && endDate) {
      dateFilter = 'WHERE DATE(submitted_at) BETWEEN $1 AND $2';
      params.push(startDate, endDate);
    } else if (startDate) {
      dateFilter = 'WHERE DATE(submitted_at) >= $1';
      params.push(startDate);
    } else if (endDate) {
      dateFilter = 'WHERE DATE(submitted_at) <= $1';
      params.push(endDate);
    }

    const totalRes = await pool.query(`SELECT COUNT(*) as total FROM survey ${dateFilter}`, params);
    const total = parseInt(totalRes.rows[0].total) || 0;

    let csat = 0, nps = 0, sqdAverages = {};
    if (total > 0) {
      // CSAT: Rating 4 and 5
      const csatRes = await pool.query(`SELECT COUNT(*) as count FROM survey ${dateFilter ? dateFilter + ' AND' : 'WHERE'} sqd0 >= 4`, params);
      csat = Math.round((parseInt(csatRes.rows[0].count) / total) * 100);

      // NPS: Promoters (5) - Detractors (1-3)
      const promoters = await pool.query(`SELECT COUNT(*) as count FROM survey ${dateFilter ? dateFilter + ' AND' : 'WHERE'} sqd0 = 5`, params);
      const detractors = await pool.query(`SELECT COUNT(*) as count FROM survey ${dateFilter ? dateFilter + ' AND' : 'WHERE'} sqd0 <= 3`, params);
      nps = Math.round(((parseInt(promoters.rows[0].count) - parseInt(detractors.rows[0].count)) / total) * 100);

      const avgRes = await pool.query(`SELECT 
        AVG(sqd1) as sqd1, AVG(sqd2) as sqd2, AVG(sqd3) as sqd3, AVG(sqd4) as sqd4,
        AVG(sqd5) as sqd5, AVG(sqd6) as sqd6, AVG(sqd7) as sqd7, AVG(sqd8) as sqd8 
        FROM survey ${dateFilter}`, params);
      
      const row = avgRes.rows[0];
      sqdAverages = {
        "Responsiveness": parseFloat(row.sqd1||0).toFixed(2),
        "Reliability": parseFloat(row.sqd2||0).toFixed(2),
        "Access & Facilities": parseFloat(row.sqd3||0).toFixed(2),
        "Communication": parseFloat(row.sqd4||0).toFixed(2),
        "Costs": parseFloat(row.sqd5||0).toFixed(2),
        "Integrity": parseFloat(row.sqd6||0).toFixed(2),
        "Assurance": parseFloat(row.sqd7||0).toFixed(2),
        "Outcome": parseFloat(row.sqd8||0).toFixed(2)
      };
    }

    res.json({ success: true, csat, nps, total, sqdAverages });
  } catch (error) {
    console.error('CSM Report error:', error);
    res.status(500).json({ success: false, message: 'Failed to generate CSM analytics' });
  }
});


// Get CSM Analytics
app.get('/api/reports/csm', async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    let dateFilter = '';
    const params = [];
    if (startDate && endDate) {
      dateFilter = 'WHERE DATE(submitted_at) BETWEEN $1 AND $2';
      params.push(startDate, endDate);
    } else if (startDate) {
      dateFilter = 'WHERE DATE(submitted_at) >= $1';
      params.push(startDate);
    } else if (endDate) {
      dateFilter = 'WHERE DATE(submitted_at) <= $1';
      params.push(endDate);
    }

    const totalRes = await pool.query(`SELECT COUNT(*) as total FROM survey ${dateFilter}`, params);
    const total = parseInt(totalRes.rows[0].total) || 0;

    let csat = 0, nps = 0, sqdAverages = {};
    if (total > 0) {
      // CSAT: Rating 4 and 5
      const csatRes = await pool.query(`SELECT COUNT(*) as count FROM survey ${dateFilter ? dateFilter + ' AND' : 'WHERE'} sqd0 >= 4`, params);
      csat = Math.round((parseInt(csatRes.rows[0].count) / total) * 100);

      // NPS: Promoters (5) - Detractors (1-3)
      const promoters = await pool.query(`SELECT COUNT(*) as count FROM survey ${dateFilter ? dateFilter + ' AND' : 'WHERE'} sqd0 = 5`, params);
      const detractors = await pool.query(`SELECT COUNT(*) as count FROM survey ${dateFilter ? dateFilter + ' AND' : 'WHERE'} sqd0 <= 3`, params);
      nps = Math.round(((parseInt(promoters.rows[0].count) - parseInt(detractors.rows[0].count)) / total) * 100);

      const avgRes = await pool.query(`SELECT 
        AVG(sqd1) as sqd1, AVG(sqd2) as sqd2, AVG(sqd3) as sqd3, AVG(sqd4) as sqd4,
        AVG(sqd5) as sqd5, AVG(sqd6) as sqd6, AVG(sqd7) as sqd7, AVG(sqd8) as sqd8 
        FROM survey ${dateFilter}`, params);
      
      const row = avgRes.rows[0];
      sqdAverages = {
        "Responsiveness": parseFloat(row.sqd1||0).toFixed(2),
        "Reliability": parseFloat(row.sqd2||0).toFixed(2),
        "Access & Facilities": parseFloat(row.sqd3||0).toFixed(2),
        "Communication": parseFloat(row.sqd4||0).toFixed(2),
        "Costs": parseFloat(row.sqd5||0).toFixed(2),
        "Integrity": parseFloat(row.sqd6||0).toFixed(2),
        "Assurance": parseFloat(row.sqd7||0).toFixed(2),
        "Outcome": parseFloat(row.sqd8||0).toFixed(2)
      };
    }

    res.json({ success: true, csat, nps, total, sqdAverages });
  } catch (error) {
    console.error('CSM Report error:', error);
    res.status(500).json({ success: false, message: 'Failed to generate CSM analytics' });
  }
});


// Get CSM Analytics
app.get('/api/reports/csm', async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    let dateFilter = '';
    const params = [];
    if (startDate && endDate) {
      dateFilter = 'WHERE DATE(submitted_at) BETWEEN $1 AND $2';
      params.push(startDate, endDate);
    } else if (startDate) {
      dateFilter = 'WHERE DATE(submitted_at) >= $1';
      params.push(startDate);
    } else if (endDate) {
      dateFilter = 'WHERE DATE(submitted_at) <= $1';
      params.push(endDate);
    }

    const totalRes = await pool.query(`SELECT COUNT(*) as total FROM survey ${dateFilter}`, params);
    const total = parseInt(totalRes.rows[0].total) || 0;

    let csat = 0, nps = 0, sqdAverages = {};
    if (total > 0) {
      // CSAT: Rating 4 and 5
      const csatRes = await pool.query(`SELECT COUNT(*) as count FROM survey ${dateFilter ? dateFilter + ' AND' : 'WHERE'} sqd0 >= 4`, params);
      csat = Math.round((parseInt(csatRes.rows[0].count) / total) * 100);

      // NPS: Promoters (5) - Detractors (1-3)
      const promoters = await pool.query(`SELECT COUNT(*) as count FROM survey ${dateFilter ? dateFilter + ' AND' : 'WHERE'} sqd0 = 5`, params);
      const detractors = await pool.query(`SELECT COUNT(*) as count FROM survey ${dateFilter ? dateFilter + ' AND' : 'WHERE'} sqd0 <= 3`, params);
      nps = Math.round(((parseInt(promoters.rows[0].count) - parseInt(detractors.rows[0].count)) / total) * 100);

      const avgRes = await pool.query(`SELECT 
        AVG(sqd1) as sqd1, AVG(sqd2) as sqd2, AVG(sqd3) as sqd3, AVG(sqd4) as sqd4,
        AVG(sqd5) as sqd5, AVG(sqd6) as sqd6, AVG(sqd7) as sqd7, AVG(sqd8) as sqd8 
        FROM survey ${dateFilter}`, params);
      
      const row = avgRes.rows[0];
      sqdAverages = {
        "Responsiveness": parseFloat(row.sqd1||0).toFixed(2),
        "Reliability": parseFloat(row.sqd2||0).toFixed(2),
        "Access & Facilities": parseFloat(row.sqd3||0).toFixed(2),
        "Communication": parseFloat(row.sqd4||0).toFixed(2),
        "Costs": parseFloat(row.sqd5||0).toFixed(2),
        "Integrity": parseFloat(row.sqd6||0).toFixed(2),
        "Assurance": parseFloat(row.sqd7||0).toFixed(2),
        "Outcome": parseFloat(row.sqd8||0).toFixed(2)
      };
    }

    res.json({ success: true, csat, nps, total, sqdAverages });
  } catch (error) {
    console.error('CSM Report error:', error);
    res.status(500).json({ success: false, message: 'Failed to generate CSM analytics' });
  }
});


// Get CSM Analytics
app.get('/api/reports/csm', async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    let dateFilter = '';
    const params = [];
    if (startDate && endDate) {
      dateFilter = 'WHERE DATE(submitted_at) BETWEEN $1 AND $2';
      params.push(startDate, endDate);
    } else if (startDate) {
      dateFilter = 'WHERE DATE(submitted_at) >= $1';
      params.push(startDate);
    } else if (endDate) {
      dateFilter = 'WHERE DATE(submitted_at) <= $1';
      params.push(endDate);
    }

    const totalRes = await pool.query(`SELECT COUNT(*) as total FROM survey ${dateFilter}`, params);
    const total = parseInt(totalRes.rows[0].total) || 0;

    let csat = 0, nps = 0, sqdAverages = {};
    if (total > 0) {
      // CSAT: Rating 4 and 5
      const csatRes = await pool.query(`SELECT COUNT(*) as count FROM survey ${dateFilter ? dateFilter + ' AND' : 'WHERE'} sqd0 >= 4`, params);
      csat = Math.round((parseInt(csatRes.rows[0].count) / total) * 100);

      // NPS: Promoters (5) - Detractors (1-3)
      const promoters = await pool.query(`SELECT COUNT(*) as count FROM survey ${dateFilter ? dateFilter + ' AND' : 'WHERE'} sqd0 = 5`, params);
      const detractors = await pool.query(`SELECT COUNT(*) as count FROM survey ${dateFilter ? dateFilter + ' AND' : 'WHERE'} sqd0 <= 3`, params);
      nps = Math.round(((parseInt(promoters.rows[0].count) - parseInt(detractors.rows[0].count)) / total) * 100);

      const avgRes = await pool.query(`SELECT 
        AVG(sqd1) as sqd1, AVG(sqd2) as sqd2, AVG(sqd3) as sqd3, AVG(sqd4) as sqd4,
        AVG(sqd5) as sqd5, AVG(sqd6) as sqd6, AVG(sqd7) as sqd7, AVG(sqd8) as sqd8 
        FROM survey ${dateFilter}`, params);
      
      const row = avgRes.rows[0];
      sqdAverages = {
        "Responsiveness": parseFloat(row.sqd1||0).toFixed(2),
        "Reliability": parseFloat(row.sqd2||0).toFixed(2),
        "Access & Facilities": parseFloat(row.sqd3||0).toFixed(2),
        "Communication": parseFloat(row.sqd4||0).toFixed(2),
        "Costs": parseFloat(row.sqd5||0).toFixed(2),
        "Integrity": parseFloat(row.sqd6||0).toFixed(2),
        "Assurance": parseFloat(row.sqd7||0).toFixed(2),
        "Outcome": parseFloat(row.sqd8||0).toFixed(2)
      };
    }

    res.json({ success: true, csat, nps, total, sqdAverages });
  } catch (error) {
    console.error('CSM Report error:', error);
    res.status(500).json({ success: false, message: 'Failed to generate CSM analytics' });
  }
});

// Get Daily Earnings (Z-Reading)
app.get('/api/reports/earnings', async (req, res) => {
  try {
    const { date } = req.query; // YYYY-MM-DD
    if (!date) return res.status(400).json({ success: false, message: 'Date is required' });

    // 1. Get Cash/Direct payments FROM pickle_appointment that were completed on this date
    // (Assuming payment_method = 'cash' and status/transport_status = 'completed')
    const cashRes = await pool.query(`
      SELECT SUM(total_amount) as total, COUNT(*) as count FROM pickle_appointment 
      WHERE (payment_method = 'cash' OR LOWER(payment_method) != 'corporate')
        AND (status = 'completed' OR transport_status = 'completed')
        AND DATE(updated_at) = $1
    `, [date]);

    // 2. Get Corporate payments logged on this date
    const corpRes = await pool.query(`
      SELECT SUM(amount) as total, COUNT(*) as count 
      FROM corporate_payments 
      WHERE payment_date = $1
    `, [date]);

    const cashTotal = parseFloat(cashRes.rows[0].total || 0);
    const cashCount = parseInt(cashRes.rows[0].count || 0);
    
    const corpTotal = parseFloat(corpRes.rows[0].total || 0);
    const corpCount = parseInt(corpRes.rows[0].count || 0);

    res.json({
      success: true,
      date,
      earnings: {
        cash: { total: cashTotal, count: cashCount },
        corporate: { total: corpTotal, count: corpCount },
        grandTotal: cashTotal + corpTotal,
        totalTransactions: cashCount + corpCount
      }
    });
  } catch (error) {
    console.error('Earnings report error:', error);
    res.status(500).json({ success: false, message: 'Failed to generate earnings report' });
  }
});

// Get appointment statistics




app.get('/api/reports/stats', async (req, res) => {
  try {
    const { startDate, endDate } = req.query;

    let dateFilter = '';
    const params = [];

    if (startDate && endDate) {
      dateFilter = 'WHERE preferred_date BETWEEN $1 AND $2';
      params.push(startDate, endDate);
    } else if (startDate) {
      dateFilter = 'WHERE preferred_date >= $1';
      params.push(startDate);
    } else if (endDate) {
      dateFilter = 'WHERE preferred_date <= $1';
      params.push(endDate);
    }

    // Total appointments by status
    const statusStats = await pool.query(
      `SELECT status, COUNT(*) as count FROM pickle_appointment ${dateFilter} GROUP BY status`,
      params
    );

    // Appointments by service type
    const serviceStats = await pool.query(
      `SELECT service_type, COUNT(*) as count FROM pickle_appointment ${dateFilter} GROUP BY service_type ORDER BY count DESC`,
      params
    );

    // Daily appointment count (last 30 days)
    const dailyStats = await pool.query(
      `SELECT preferred_date as date, COUNT(*) as count FROM pickle_appointment
       WHERE preferred_date >= CURRENT_DATE - INTERVAL '30 days'
       GROUP BY preferred_date
       ORDER BY preferred_date ASC`
    );

    // Peak hours
    const hourlyStats = await pool.query(
      `SELECT preferred_time as time, COUNT(*) as count FROM pickle_appointment ${dateFilter}
       GROUP BY preferred_time
       ORDER BY count DESC`,
      params
    );

    // Total counts
    const totals = await pool.query(
      `SELECT COUNT(*) as total,
        COUNT(CASE WHEN status = 'completed' THEN 1 END) as completed,
        COUNT(CASE WHEN status = 'cancelled' THEN 1 END) as cancelled,
        COUNT(CASE WHEN status = 'pending' THEN 1 END) as pending,
        COUNT(CASE WHEN status = 'confirmed' THEN 1 END) as confirmed FROM pickle_appointment ${dateFilter}`,
      params
    );

    res.json({
      success: true,
      stats: {
        totals: totals.rows[0],
        byStatus: statusStats.rows,
        byService: serviceStats.rows,
        daily: dailyStats.rows,
        hourly: hourlyStats.rows
      }
    });
  } catch (error) {
    console.error('Error fetching stats:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch statistics' });
  }
});

// ==================== EXPORT TO CSV ====================

// Export appointments to CSV
app.get('/api/export/appointments', async (req, res) => {
  try {
    const { startDate, endDate, status } = req.query;

    let sql = 'SELECT * FROM pickle_appointment WHERE 1=1';
    const params = [];
    let paramIndex = 1;

    if (startDate) {
      sql += ` AND preferred_date >= $${paramIndex}`;
      params.push(startDate);
      paramIndex++;
    }

    if (endDate) {
      sql += ` AND preferred_date <= $${paramIndex}`;
      params.push(endDate);
      paramIndex++;
    }

    if (status && status !== 'all') {
      sql += ` AND status = $${paramIndex}`;
      params.push(status);
    }

    sql += ' ORDER BY preferred_date DESC, preferred_time DESC';

    const result = await pool.query(sql, params);

    // Convert to CSV
    const headers = ['ID', 'Full Name', 'Phone', 'Email', 'Service', 'Date', 'Time', 'Status', 'Notes', 'Created At'];
    const csvRows = [headers.join(',')];

    result.rows.forEach(row => {
      const values = [
        row.id,
        `"${row.full_name}"`,
        row.phone_number,
        row.email,
        `"${row.service_type}"`,
        row.preferred_date,
        row.preferred_time,
        row.status,
        `"${(row.notes || '').replace(/"/g, '""')}"`,
        row.created_at
      ];
      csvRows.push(values.join(','));
    });

    const csv = csvRows.join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename=appointments_${new Date().toISOString().split('T')[0]}.csv`);
    res.send(csv);
  } catch (error) {
    console.error('Export error:', error);
    res.status(500).json({ success: false, message: 'Failed to export data' });
  }
});

// Get trips list for reports preview
app.get('/api/reports/trips', async (req, res) => {
  try {
    const { startDate, endDate, status } = req.query;
    let sql = `
      SELECT a.*, r.name as rider_name, r.plate_number, r.vehicle_type FROM pickle_appointment a
      LEFT JOIN riders r ON a.rider_id = r.id
      JOIN booking_services s ON a.service_type = s.name
      WHERE s.category ILIKE 'TRANSPORT'
    `;
    const params = [];
    let paramIndex = 1;

    if (startDate) {
      sql += ` AND a.preferred_date >= $${paramIndex}`;
      params.push(startDate);
      paramIndex++;
    }

    if (endDate) {
      sql += ` AND a.preferred_date <= $${paramIndex}`;
      params.push(endDate);
      paramIndex++;
    }

    if (status && status !== 'all') {
      sql += ` AND a.transport_status = $${paramIndex}`;
      params.push(status);
    }

    sql += ' ORDER BY a.preferred_date DESC, a.preferred_time DESC';

    const { rows } = await pool.query(sql, params);
    res.json({ success: true, trips: rows });
  } catch (error) {
    console.error('Fetch report trips error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch report trips' });
  }
});

// Export trips report to CSV
app.get('/api/export/trips', async (req, res) => {
  try {
    const { startDate, endDate, status } = req.query;

    let sql = `
      SELECT a.*, r.name as rider_name, r.plate_number, r.vehicle_type FROM pickle_appointment a
      LEFT JOIN riders r ON a.rider_id = r.id
      JOIN booking_services s ON a.service_type = s.name
      WHERE s.category ILIKE 'TRANSPORT'
    `;
    const params = [];
    let paramIndex = 1;

    if (startDate) {
      sql += ` AND a.preferred_date >= $${paramIndex}`;
      params.push(startDate);
      paramIndex++;
    }

    if (endDate) {
      sql += ` AND a.preferred_date <= $${paramIndex}`;
      params.push(endDate);
      paramIndex++;
    }

    if (status && status !== 'all') {
      sql += ` AND a.transport_status = $${paramIndex}`;
      params.push(status);
    }

    sql += ' ORDER BY a.preferred_date DESC, a.preferred_time DESC';

    const result = await pool.query(sql, params);

    // Convert to CSV
    const headers = [
      'Trip ID',
      'Passenger Name',
      'Passenger Phone',
      'Pickup Location',
      'Destination Location',
      'Preferred Date',
      'Preferred Time',
      'Driver Name',
      'Driver Plate',
      'Vehicle Type',
      'Fare Amount',
      'Trip Status',
      'Overall Status',
      'Created At'
    ];
    const csvRows = [headers.join(',')];

    result.rows.forEach(row => {
      const values = [
        row.id,
        `"${(row.full_name || '').replace(/"/g, '""')}"`,
        row.phone_number || '',
        `"${(row.pickup_location || '').replace(/"/g, '""')}"`,
        `"${(row.destination_location || '').replace(/"/g, '""')}"`,
        row.preferred_date || '',
        row.preferred_time || '',
        `"${(row.rider_name || 'Unassigned').replace(/"/g, '""')}"`,
        row.plate_number || '',
        row.vehicle_type || '',
        row.total_amount || 0,
        row.transport_status || '',
        row.status || '',
        row.created_at || ''
      ];
      csvRows.push(values.join(','));
    });

    const csv = csvRows.join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename=trips_report_${new Date().toISOString().split('T')[0]}.csv`);
    res.send(csv);
  } catch (error) {
    console.error('Trip export error:', error);
    res.status(500).json({ success: false, message: 'Failed to export trip data' });
  }
});

// ==================== CALENDAR DATA ====================

// Get appointments for calendar view
app.get('/api/calendar', async (req, res) => {
  try {
    const { month, year } = req.query;

    const startDate = `${year}-${String(month).padStart(2, '0')}-01`;
    const lastDay = new Date(parseInt(year), parseInt(month), 0).getDate();
    const endDate = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

    const appointments = await pool.query(
      `SELECT a.id, a.full_name, a.phone_number, a.service_type,
              TO_CHAR(a.preferred_date AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD') AS preferred_date,
              a.preferred_time, a.status, a.transport_status, a.pickup_location, a.destination_location, a.total_amount,
              a.rider_id, r.name as rider_name, r.vehicle_type, r.plate_number FROM pickle_appointment a
       LEFT JOIN riders r ON a.rider_id = r.id
       WHERE a.preferred_date AT TIME ZONE 'Asia/Manila' >= $1::date
         AND a.preferred_date AT TIME ZONE 'Asia/Manila' <= ($2::date + interval '1 day' - interval '1 second')
       ORDER BY a.preferred_date, a.preferred_time`,
      [startDate, endDate]
    );

    const blockedDates = await pool.query(
      `SELECT blocked_date, reason FROM blocked_dates
       WHERE blocked_date >= $1 AND blocked_date <= $2`,
      [startDate, endDate]
    );

    res.json({
      success: true,
      appointments: appointments.rows,
      blockedDates: blockedDates.rows
    });
  } catch (error) {
    console.error('Calendar error:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch calendar data' });
  }
});

// ==================== SEND SMS NOTIFICATION ====================

// Send SMS reminder manually
app.post('/api/send-sms', async (req, res) => {
  try {
    const { appointmentId, message } = req.body;

    const appointment = await pool.query(
      'SELECT * FROM pickle_appointment WHERE id = $1',
      [appointmentId]
    );

    if (appointment.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Appointment not found' });
    }

    const apt = appointment.rows[0];
    const smsTplReminder = getSetting('sms_reminder', 'Hi {name}, reminder: Your appointment at {clinic_name} is on {date} at {time}. Ref#{ref}');
    const smsMessage = message || applyTemplate(smsTplReminder, makeVars(apt));

    const sent = await sendSMS(apt.phone_number, smsMessage);

    if (sent) {
      res.json({ success: true, message: 'SMS sent successfully' });
    } else {
      res.status(500).json({ success: false, message: 'Failed to send SMS. Check API key configuration.' });
    }
  } catch (error) {
    console.error('SMS send error:', error);
    res.status(500).json({ success: false, message: 'Failed to send SMS' });
  }
});

// ==================== QUEUE SYSTEM ENDPOINTS ====================

// Get active transaction types
app.get('/api/queue/transaction-types', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM queue_transaction_types WHERE active = true ORDER BY name');
    res.json({ success: true, types: result.rows });
  } catch (error) {
    console.error('Error fetching transaction types:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch transaction types' });
  }
});

// Create a queue ticket
app.post('/api/queue/tickets', async (req, res) => {
  try {
    const { customerName, cellphoneNumber, transactionType, isPriority, priorityType } = req.body;

    // Get prefix for this transaction type
    const typeResult = await pool.query(
      'SELECT prefix FROM queue_transaction_types WHERE name = $1 AND active = true',
      [transactionType]
    );
    const prefix = typeResult.rows.length > 0 ? typeResult.rows[0].prefix : 'GN';

    // Get next number for this transaction type today
    const countResult = await pool.query(
      "SELECT COUNT(*) as count FROM queue_tickets WHERE transaction_type = $1 AND queue_date = CURRENT_DATE",
      [transactionType]
    );
    const nextNum = parseInt(countResult.rows[0].count) + 1;
    const ticketNumber = `${prefix}-${String(nextNum).padStart(3, '0')}`;

    // Get queue position (how many waiting ahead)
    const posResult = await pool.query(
      "SELECT COUNT(*) as count FROM queue_tickets WHERE status = 'waiting' AND queue_date = CURRENT_DATE"
    );
    const position = parseInt(posResult.rows[0].count) + 1;

    const result = await pool.query(
      `INSERT INTO queue_tickets (ticket_number, customer_name, cellphone_number, transaction_type, status, queue_date, is_priority, priority_type)
       VALUES ($1, $2, $3, $4, 'waiting', CURRENT_DATE, $5, $6) RETURNING *`,
      [ticketNumber, customerName, cellphoneNumber, transactionType, isPriority || false, priorityType || null]
    );

    res.json({ success: true, ticket: result.rows[0], position });
  } catch (error) {
    console.error('Error creating ticket:', error);
    res.status(500).json({ success: false, message: 'Failed to create ticket' });
  }
});

// Get queue display data (public)

// Batch generate manual tickets
app.post('/api/queue/batch-generate', async (req, res) => {
  const client = await pool.connect();
  try {
    const { start, end, prefix, transactionType } = req.body;
    const startNum = parseInt(start);
    const endNum = parseInt(end);

    if (isNaN(startNum) || isNaN(endNum) || startNum > endNum) {
      return res.status(400).json({ success: false, message: 'Invalid range' });
    }

    await client.query('BEGIN');
    const createdTickets = [];

    for (let i = startNum; i <= endNum; i++) {
        const ticketNumber = `${prefix || 'M'}-${String(i).padStart(3, '0')}`;
        const result = await client.query(
            `INSERT INTO queue_tickets (ticket_number, customer_name, cellphone_number, transaction_type, status, queue_date)
             VALUES ($1, $2, $3, $4, 'waiting', CURRENT_DATE) RETURNING *`,
            [ticketNumber, 'Manual Ticket', '', transactionType || 'Manual']
        );
        createdTickets.push(result.rows[0]);
    }

    await client.query('COMMIT');
    res.json({ success: true, count: createdTickets.length });
  } catch (error) {
    if (client) await client.query('ROLLBACK');
    console.error('Batch error:', error);
    res.status(500).json({ success: false, message: 'Failed to generate batch' });
  } finally {
    if (client) client.release();
  }
});



app.get('/api/queue/display', async (req, res) => {
  try {
    const serving = await pool.query(
      "SELECT * FROM queue_tickets WHERE status = 'serving' AND queue_date = CURRENT_DATE ORDER BY called_at DESC"
    );
    const waiting = await pool.query(
      "SELECT * FROM queue_tickets WHERE status = 'waiting' AND queue_date = CURRENT_DATE ORDER BY is_priority DESC, created_at ASC"
    );

    // Calculate average serving time from today's completed tickets
    const avgResult = await pool.query(
      `SELECT AVG(EXTRACT(EPOCH FROM (completed_at - called_at))) as avg_seconds
       FROM queue_tickets
       WHERE status = 'completed' AND queue_date = CURRENT_DATE
       AND completed_at IS NOT NULL AND called_at IS NOT NULL`
    );
    const avgServingTime = Math.round(avgResult.rows[0].avg_seconds) || 300; // default 5 min

    // Add estimated wait time to each waiting ticket based on position
    const waitingWithEstimates = waiting.rows.map((ticket, index) => ({
      ...ticket,
      estimatedWait: (index + 1) * avgServingTime
    }));

    res.json({ success: true, serving: serving.rows, waiting: waitingWithEstimates, avgServingTime });
  } catch (error) {
    console.error('Error fetching display data:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch display data' });
  }
});

// Get all teller windows
app.get('/api/queue/tellers', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT t.*,
        COALESCE(
          json_agg(json_build_object('id', tt.id, 'name', tt.name, 'prefix', tt.prefix))
          FILTER (WHERE tt.id IS NOT NULL), '[]'
        ) as assigned_types
      FROM queue_tellers t
      LEFT JOIN queue_window_transactions wt ON t.id = wt.teller_id
      LEFT JOIN queue_transaction_types tt ON wt.transaction_type_id = tt.id AND tt.active = true
      WHERE t.is_active = true
      GROUP BY t.id
      ORDER BY t.window_name
    `);
    res.json({ success: true, tellers: result.rows });
  } catch (error) {
    console.error('Error fetching tellers:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch tellers' });
  }
});

// Get current ticket for a teller window
app.get('/api/queue/teller/:windowName/current', async (req, res) => {
  try {
    const { windowName } = req.params;
    const result = await pool.query(
      "SELECT * FROM queue_tickets WHERE teller_window = $1 AND status = 'serving' AND queue_date = CURRENT_DATE LIMIT 1",
      [windowName]
    );
    const skipped = await pool.query(
      "SELECT * FROM queue_tickets WHERE teller_window = $1 AND status = 'skipped' AND queue_date = CURRENT_DATE ORDER BY called_at DESC",
      [windowName]
    );
    const completedCount = await pool.query(
      "SELECT COUNT(*) as count FROM queue_tickets WHERE teller_window = $1 AND status = 'completed' AND queue_date = CURRENT_DATE",
      [windowName]
    );
    // Get assigned transaction types for this window
    const assignedTypes = await pool.query(
      `SELECT tt.name FROM queue_window_transactions wt
       JOIN queue_tellers t ON wt.teller_id = t.id
       JOIN queue_transaction_types tt ON wt.transaction_type_id = tt.id
       WHERE t.window_name = $1 AND t.is_active = true AND tt.active = true`,
      [windowName]
    );
    const typeNames = assignedTypes.rows.map(r => r.name);

    // Filter waiting tickets by assigned types if any
    let waitingTickets;
    if (typeNames.length > 0) {
      waitingTickets = await pool.query(
        "SELECT * FROM queue_tickets WHERE status = 'waiting' AND queue_date = CURRENT_DATE AND transaction_type = ANY($1::text[]) ORDER BY is_priority DESC, created_at ASC",
        [typeNames]
      );
    } else {
      waitingTickets = await pool.query(
        "SELECT * FROM queue_tickets WHERE status = 'waiting' AND queue_date = CURRENT_DATE ORDER BY is_priority DESC, created_at ASC"
      );
    }
    // Average serving time for this window today
    const avgServing = await pool.query(
      `SELECT AVG(EXTRACT(EPOCH FROM (completed_at - called_at))) as avg_seconds
       FROM queue_tickets
       WHERE teller_window = $1 AND status = 'completed' AND queue_date = CURRENT_DATE
       AND completed_at IS NOT NULL AND called_at IS NOT NULL`,
      [windowName]
    );

    res.json({
      success: true,
      current: result.rows[0] || null,
      skipped: skipped.rows,
      completedCount: parseInt(completedCount.rows[0].count),
      waitingCount: waitingTickets.rows.length,
      waitingTickets: waitingTickets.rows,
      assignedTypes: typeNames,
      avgServingTime: Math.round(avgServing.rows[0].avg_seconds) || 0
    });
  } catch (error) {
    console.error('Error fetching teller current:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch current ticket' });
  }
});

// Teller calls next ticket
app.post('/api/queue/teller/next', async (req, res) => {
  try {
    const { windowName, tellerName } = req.body;

    // Check if teller already has a serving ticket
    const existing = await pool.query(
      "SELECT * FROM queue_tickets WHERE teller_window = $1 AND status = 'serving' AND queue_date = CURRENT_DATE",
      [windowName]
    );
    if (existing.rows.length > 0) {
      return res.status(400).json({ success: false, message: 'Please complete or skip the current ticket first' });
    }

    // Get assigned transaction types for this window
    const assignedTypes = await pool.query(
      `SELECT tt.name FROM queue_window_transactions wt
       JOIN queue_tellers t ON wt.teller_id = t.id
       JOIN queue_transaction_types tt ON wt.transaction_type_id = tt.id
       WHERE t.window_name = $1 AND t.is_active = true AND tt.active = true`,
      [windowName]
    );
    const typeNames = assignedTypes.rows.map(r => r.name);

    // Get next waiting ticket (Priority first, then FIFO), filtered by assigned types if any
    let next;
    if (typeNames.length > 0) {
      next = await pool.query(
        "SELECT * FROM queue_tickets WHERE status = 'waiting' AND queue_date = CURRENT_DATE AND transaction_type = ANY($1::text[]) ORDER BY is_priority DESC, created_at ASC LIMIT 1",
        [typeNames]
      );
    } else {
      next = await pool.query(
        "SELECT * FROM queue_tickets WHERE status = 'waiting' AND queue_date = CURRENT_DATE ORDER BY is_priority DESC, created_at ASC LIMIT 1"
      );
    }

    if (next.rows.length === 0) {
      return res.json({ success: false, message: typeNames.length > 0 ? 'No matching tickets waiting for this window' : 'No tickets waiting in queue' });
    }

    const ticket = next.rows[0];
    const result = await pool.query(
      "UPDATE queue_tickets SET status = 'serving', teller_window = $1, teller_name = $2, called_at = NOW() WHERE id = $3 RETURNING *",
      [windowName, tellerName || null, ticket.id]
    );

    res.json({ success: true, ticket: result.rows[0] });
  } catch (error) {
    console.error('Error calling next ticket:', error);
    res.status(500).json({ success: false, message: 'Failed to call next ticket' });
  }
});

// Complete a ticket
// Re-announce a ticket (broadcasts to display board via WebSocket)
app.post('/api/queue/tickets/:id/reannounce', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query('SELECT * FROM queue_tickets WHERE id = $1', [id]);
    if (!result.rows[0]) return res.status(404).json({ success: false, message: 'Ticket not found' });
    wsBroadcast({ type: 'reannounce', ticket: result.rows[0] });
    res.json({ success: true });
  } catch (error) {
    console.error('Error re-announcing ticket:', error);
    res.status(500).json({ success: false, message: 'Failed to re-announce ticket' });
  }
});

// Void a ticket
app.patch('/api/queue/tickets/:id/void', async (req, res) => {
  try {
    const { id } = req.params;
    const { reason, note } = req.body;
    if (!reason) return res.status(400).json({ success: false, message: 'Void reason is required' });

    // Ensure columns exist (safe migration)
    await pool.query(`ALTER TABLE queue_tickets ADD COLUMN IF NOT EXISTS void_reason TEXT`);
    await pool.query(`ALTER TABLE queue_tickets ADD COLUMN IF NOT EXISTS void_note TEXT`);

    const result = await pool.query(
      "UPDATE queue_tickets SET status = 'voided', completed_at = NOW(), void_reason = $1, void_note = $2 WHERE id = $3 RETURNING *",
      [reason, note || null, id]
    );
    if (result.rows.length === 0) return res.status(404).json({ success: false, message: 'Ticket not found' });
    res.json({ success: true, ticket: result.rows[0] });
  } catch (error) {
    console.error('Error voiding ticket:', error);
    res.status(500).json({ success: false, message: 'Failed to void ticket' });
  }
});

app.patch('/api/queue/tickets/:id/complete', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      "UPDATE queue_tickets SET status = 'completed', completed_at = NOW() WHERE id = $1 RETURNING *",
      [id]
    );
    res.json({ success: true, ticket: result.rows[0] });
  } catch (error) {
    console.error('Error completing ticket:', error);
    res.status(500).json({ success: false, message: 'Failed to complete ticket' });
  }
});

// Skip a ticket
app.patch('/api/queue/tickets/:id/skip', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      "UPDATE queue_tickets SET status = 'skipped' WHERE id = $1 RETURNING *",
      [id]
    );
    res.json({ success: true, ticket: result.rows[0] });
  } catch (error) {
    console.error('Error skipping ticket:', error);
    res.status(500).json({ success: false, message: 'Failed to skip ticket' });
  }
});

// Recall a skipped ticket
app.patch('/api/queue/tickets/:id/recall', async (req, res) => {
  try {
    const { id } = req.params;
    const { windowName, tellerName } = req.body;

    // Check if teller already serving
    const existing = await pool.query(
      "SELECT * FROM queue_tickets WHERE teller_window = $1 AND status = 'serving' AND queue_date = CURRENT_DATE",
      [windowName]
    );
    if (existing.rows.length > 0) {
      return res.status(400).json({ success: false, message: 'Please complete or skip the current ticket first' });
    }

    const result = await pool.query(
      "UPDATE queue_tickets SET status = 'serving', teller_window = $1, teller_name = $2, called_at = NOW() WHERE id = $3 AND status = 'skipped' RETURNING *",
      [windowName, tellerName || null, id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Ticket not found or not skipped' });
    }
    res.json({ success: true, ticket: result.rows[0] });
  } catch (error) {
    console.error('Error recalling ticket:', error);
    res.status(500).json({ success: false, message: 'Failed to recall ticket' });
  }
});

// Transfer a ticket to another teller window
app.patch('/api/queue/tickets/:id/transfer', async (req, res) => {
  try {
    const { id } = req.params;
    const { targetWindow } = req.body;

    if (!targetWindow) {
      return res.status(400).json({ success: false, message: 'Target window is required' });
    }

    // Check if target window already has a serving ticket
    const existing = await pool.query(
      "SELECT * FROM queue_tickets WHERE teller_window = $1 AND status = 'serving' AND queue_date = CURRENT_DATE",
      [targetWindow]
    );

    if (existing.rows.length > 0) {
      // Target window is busy Ã¢â‚¬â€ put ticket back to waiting, it will be next in line
      const result = await pool.query(
        "UPDATE queue_tickets SET status = 'waiting', teller_window = NULL, called_at = NULL WHERE id = $1 AND status = 'serving' RETURNING *",
        [id]
      );
      if (result.rows.length === 0) {
        return res.status(404).json({ success: false, message: 'Ticket not found or not currently being served' });
      }
      res.json({ success: true, ticket: result.rows[0], message: `Ticket transferred. ${targetWindow} is busy, ticket is back in the waiting queue.` });
    } else {
      // Target window is free Ã¢â‚¬â€ assign directly
      const result = await pool.query(
        "UPDATE queue_tickets SET status = 'serving', teller_window = $1, called_at = NOW() WHERE id = $2 AND status = 'serving' RETURNING *",
        [targetWindow, id]
      );
      if (result.rows.length === 0) {
        return res.status(404).json({ success: false, message: 'Ticket not found or not currently being served' });
      }
      res.json({ success: true, ticket: result.rows[0], message: `Ticket transferred to ${targetWindow} and is now being served.` });
    }
  } catch (error) {
    console.error('Error transferring ticket:', error);
    res.status(500).json({ success: false, message: 'Failed to transfer ticket' });
  }
});

// Get all today's tickets (admin)
app.get('/api/queue/tickets', async (req, res) => {
  try {
    const tickets = await pool.query(
      "SELECT * FROM queue_tickets WHERE queue_date = CURRENT_DATE ORDER BY created_at ASC"
    );
    const stats = await pool.query(
      `SELECT
        COUNT(*) FILTER (WHERE status = 'waiting') as waiting,
        COUNT(*) FILTER (WHERE status = 'serving') as serving,
        COUNT(*) FILTER (WHERE status = 'completed') as completed,
        COUNT(*) FILTER (WHERE status = 'skipped') as skipped,
        COUNT(*) as total
       FROM queue_tickets WHERE queue_date = CURRENT_DATE`
    );
    res.json({ success: true, tickets: tickets.rows, stats: stats.rows[0] });
  } catch (error) {
    console.error('Error fetching queue tickets:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch tickets' });
  }
});

// Batch issue tickets by range (staff/reception)
app.post('/api/queue/batch-issue', async (req, res) => {
  try {
    const { transactionType, from, to } = req.body;

    const fromNum = parseInt(from);
    const toNum = parseInt(to);

    if (!transactionType || isNaN(fromNum) || isNaN(toNum) || fromNum < 1 || toNum < fromNum) {
      return res.status(400).json({ success: false, message: 'Invalid range or transaction type.' });
    }
    if (toNum - fromNum + 1 > 200) {
      return res.status(400).json({ success: false, message: 'Batch cannot exceed 200 tickets.' });
    }

    // Get prefix for this transaction type
    const typeResult = await pool.query(
      'SELECT prefix FROM queue_transaction_types WHERE name = $1 AND active = true',
      [transactionType]
    );
    const prefix = typeResult.rows.length > 0 ? typeResult.rows[0].prefix : 'GN';

    // Find which numbers in the range already exist today to avoid duplicates
    const existing = await pool.query(
      "SELECT ticket_number FROM queue_tickets WHERE transaction_type = $1 AND queue_date = CURRENT_DATE",
      [transactionType]
    );
    const existingNums = new Set(existing.rows.map(r => r.ticket_number));

    const created = [];
    const skipped = [];

    for (let num = fromNum; num <= toNum; num++) {
      const ticketNumber = `${prefix}-${String(num).padStart(3, '0')}`;
      if (existingNums.has(ticketNumber)) {
        skipped.push(ticketNumber);
        continue;
      }
      const result = await pool.query(
        `INSERT INTO queue_tickets (ticket_number, customer_name, cellphone_number, transaction_type, status, queue_date, is_priority, priority_type)
         VALUES ($1, 'Walk-in', '', $2, 'waiting', CURRENT_DATE, false, null) RETURNING *`,
        [ticketNumber, transactionType]
      );
      created.push(result.rows[0]);
    }

    res.json({ success: true, created, skipped, total: created.length });
  } catch (error) {
    console.error('Error creating batch tickets:', error);
    res.status(500).json({ success: false, message: 'Failed to create batch tickets' });
  }
});

// Reset today's queue (admin)
app.post('/api/queue/reset', async (req, res) => {
  try {
    await pool.query("DELETE FROM queue_tickets WHERE queue_date = CURRENT_DATE");
    res.json({ success: true, message: 'Queue has been reset' });
  } catch (error) {
    console.error('Error resetting queue:', error);
    res.status(500).json({ success: false, message: 'Failed to reset queue' });
  }
});

// Add transaction type (admin)
app.post('/api/queue/transaction-types', async (req, res) => {
  try {
    const { name, prefix } = req.body;
    const result = await pool.query(
      'INSERT INTO queue_transaction_types (name, prefix) VALUES ($1, $2) RETURNING *',
      [name, prefix.toUpperCase()]
    );
    res.json({ success: true, type: result.rows[0] });
  } catch (error) {
    console.error('Error adding transaction type:', error);
    res.status(500).json({ success: false, message: 'Failed to add transaction type' });
  }
});

// Delete transaction type (admin)
app.delete('/api/queue/transaction-types/:id', async (req, res) => {
  try {
    await pool.query('UPDATE queue_transaction_types SET active = false WHERE id = $1', [req.params.id]);
    res.json({ success: true, message: 'Transaction type removed' });
  } catch (error) {
    console.error('Error deleting transaction type:', error);
    res.status(500).json({ success: false, message: 'Failed to delete transaction type' });
  }
});

// Add teller window (admin)
app.post('/api/queue/tellers', async (req, res) => {
  try {
    const { windowName } = req.body;
    const result = await pool.query(
      'INSERT INTO queue_tellers (window_name) VALUES ($1) RETURNING *',
      [windowName]
    );
    res.json({ success: true, teller: result.rows[0] });
  } catch (error) {
    console.error('Error adding teller:', error);
    res.status(500).json({ success: false, message: 'Failed to add teller window' });
  }
});

// Delete teller window (admin)
app.delete('/api/queue/tellers/:id', async (req, res) => {
  try {
    await pool.query('UPDATE queue_tellers SET is_active = false WHERE id = $1', [req.params.id]);
    res.json({ success: true, message: 'Teller window removed' });
  } catch (error) {
    console.error('Error deleting teller:', error);
    res.status(500).json({ success: false, message: 'Failed to delete teller window' });
  }
});

// Get marquee text
app.get('/api/queue/marquee', async (req, res) => {
  try {
    const result = await pool.query("SELECT value FROM queue_settings WHERE key = 'marquee_text'");
    res.json({ success: true, text: result.rows[0]?.value || '' });
  } catch (error) {
    console.error('Error fetching marquee:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch marquee text' });
  }
});

// Get default queue display template
app.get('/api/queue/display-template', async (req, res) => {
  try {
    const result = await pool.query("SELECT value FROM queue_settings WHERE key = 'display_template'");
    const template = result.rows[0]?.value || 'template1';
    res.json({ success: true, template });
  } catch (error) {
    console.error('Error fetching display template:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch display template' });
  }
});

// Update marquee text
// Update window-transaction assignments
app.put('/api/queue/window-transactions/:tellerId', async (req, res) => {
  try {
    const { tellerId } = req.params;
    const { transactionTypeIds } = req.body;

    // Delete existing assignments
    await pool.query('DELETE FROM queue_window_transactions WHERE teller_id = $1', [tellerId]);

    // Insert new assignments
    if (transactionTypeIds && transactionTypeIds.length > 0) {
      const values = transactionTypeIds.map((_, i) => `($1, $${i + 2})`).join(', ');
      await pool.query(
        `INSERT INTO queue_window_transactions (teller_id, transaction_type_id) VALUES ${values}`,
        [tellerId, ...transactionTypeIds]
      );
    }

    res.json({ success: true, message: 'Window assignments updated' });
  } catch (error) {
    console.error('Error updating window assignments:', error);
    res.status(500).json({ success: false, message: 'Failed to update assignments' });
  }
});

app.put('/api/queue/marquee', async (req, res) => {
  try {
    const { text } = req.body;
    await pool.query(
      "INSERT INTO queue_settings (key, value) VALUES ('marquee_text', $1) ON CONFLICT (key) DO UPDATE SET value = $1",
      [text]
    );
    res.json({ success: true, message: 'Marquee text updated' });
  } catch (error) {
    console.error('Error updating marquee:', error);
    res.status(500).json({ success: false, message: 'Failed to update marquee text' });
  }
});

// Update default queue display template
app.put('/api/queue/display-template', async (req, res) => {
  try {
    const { template } = req.body;
    const allowed = ['template1', 'template2', 'template3', 'template4', 'template5', 'template6'];
    if (!allowed.includes(template)) {
      return res.status(400).json({ success: false, message: 'Invalid template value' });
    }

    await pool.query(
      "INSERT INTO queue_settings (key, value) VALUES ('display_template', $1) ON CONFLICT (key) DO UPDATE SET value = $1",
      [template]
    );
    res.json({ success: true, message: 'Display template updated' });
  } catch (error) {
    console.error('Error updating display template:', error);
    res.status(500).json({ success: false, message: 'Failed to update display template' });
  }
});

// Queue Reports
app.get('/api/queue/reports', async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    const start = startDate || new Date().toISOString().split('T')[0];
    const end = endDate || new Date().toISOString().split('T')[0];

    // Summary stats
    const summary = await pool.query(
      `SELECT
        COUNT(*) as total,
        COUNT(*) FILTER (WHERE status = 'completed') as completed,
        COUNT(*) FILTER (WHERE status = 'skipped') as skipped,
        COUNT(*) FILTER (WHERE is_priority = true) as priority_count,
        AVG(EXTRACT(EPOCH FROM (called_at - created_at))) FILTER (WHERE called_at IS NOT NULL) as avg_wait_time,
        AVG(EXTRACT(EPOCH FROM (completed_at - called_at))) FILTER (WHERE completed_at IS NOT NULL AND called_at IS NOT NULL) as avg_serving_time
      FROM queue_tickets
      WHERE queue_date >= $1 AND queue_date <= $2`,
      [start, end]
    );

    // Peak hour
    const peakHour = await pool.query(
      `SELECT EXTRACT(HOUR FROM created_at)::int as hour, COUNT(*) as count
       FROM queue_tickets
       WHERE queue_date >= $1 AND queue_date <= $2
       GROUP BY hour ORDER BY count DESC LIMIT 1`,
      [start, end]
    );

    // By transaction type
    const byType = await pool.query(
      `SELECT transaction_type as type, COUNT(*) as count,
        AVG(EXTRACT(EPOCH FROM (called_at - created_at))) FILTER (WHERE called_at IS NOT NULL) as avg_wait
       FROM queue_tickets
       WHERE queue_date >= $1 AND queue_date <= $2
       GROUP BY transaction_type ORDER BY count DESC`,
      [start, end]
    );

    // By day
    const byDay = await pool.query(
      `SELECT queue_date as date, COUNT(*) as total,
        COUNT(*) FILTER (WHERE status = 'completed') as completed
       FROM queue_tickets
       WHERE queue_date >= $1 AND queue_date <= $2
       GROUP BY queue_date ORDER BY queue_date`,
      [start, end]
    );

    // By hour
    const byHour = await pool.query(
      `SELECT EXTRACT(HOUR FROM created_at)::int as hour, COUNT(*) as count
       FROM queue_tickets
       WHERE queue_date >= $1 AND queue_date <= $2
       GROUP BY hour ORDER BY hour`,
      [start, end]
    );

    const s = summary.rows[0];
    res.json({
      success: true,
      summary: {
        totalTickets: parseInt(s.total),
        completed: parseInt(s.completed),
        skipped: parseInt(s.skipped),
        priorityCount: parseInt(s.priority_count),
        avgWaitTime: Math.round(s.avg_wait_time) || 0,
        avgServingTime: Math.round(s.avg_serving_time) || 0,
        peakHour: peakHour.rows[0]?.hour ?? null
      },
      byTransactionType: byType.rows.map(r => ({
        type: r.type,
        count: parseInt(r.count),
        avgWait: Math.round(r.avg_wait) || 0
      })),
      byDay: byDay.rows.map(r => ({
        date: r.date,
        total: parseInt(r.total),
        completed: parseInt(r.completed)
      })),
      byHour: byHour.rows.map(r => ({
        hour: parseInt(r.hour),
        count: parseInt(r.count)
      }))
    });
  } catch (error) {
    console.error('Error fetching queue reports:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch reports' });
  }
});

// Corporate Accounts
app.get('/api/corporate-accounts', async (req, res) => {
  try {
    const { rows } = await pool.query("SELECT * FROM pickle_corporate_accounts ORDER BY created_at DESC");
    res.json({ success: true, accounts: rows });
  } catch (error) {
    console.error('Error fetching corporate accounts:', error);
    res.status(500).json({ success: false });
  }
});

app.get('/api/corporate-accounts/validate/:accountNumber', async (req, res) => {
  try {
    const { accountNumber } = req.params;
    const { rows } = await pool.query('SELECT id, company_name, status, credit_limit, balance FROM pickle_corporate_accounts WHERE UPPER(account_number) = UPPER($1)', [(accountNumber || '').trim()]);
    if (rows.length > 0) {
      const account = rows[0];
      if (account.status !== 'active') {
        return res.json({ valid: false, message: 'Account is inactive or suspended.' });
      }
      res.json({ valid: true, account });
    } else {
      res.json({ valid: false, message: 'Corporate account not found.' });
    }
  } catch (error) {
    console.error('Validation error:', error);
    res.status(500).json({ valid: false, message: 'Server error during validation.' });
  }
});

app.post('/api/corporate-accounts', async (req, res) => {
  try {
    const { account_number, company_name, contact_person, contact_email, contact_phone, credit_limit } = req.body;
    
    // Explicit check for unique account number
    const existing = await pool.query('SELECT id FROM pickle_corporate_accounts WHERE account_number = $1', [account_number]);
    if (existing.rows.length > 0) {
      return res.status(400).json({ success: false, message: `Account number ${account_number} already exists.` });
    }

    await pool.query(
      `INSERT INTO pickle_corporate_accounts (account_number, company_name, contact_person, contact_email, contact_phone, credit_limit) 
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [account_number, company_name, contact_person, contact_email, contact_phone, credit_limit || 0]
    );
    res.json({ success: true });
  } catch (error) {
    console.error('Error creating corporate account:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

app.put('/api/corporate-accounts/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { account_number, company_name, contact_person, contact_email, contact_phone, credit_limit, status } = req.body;
    await pool.query(
      `UPDATE pickle_corporate_accounts SET account_number = $1, company_name = $2, contact_person = $3, contact_email = $4, contact_phone = $5, credit_limit = $6, status = $7
       WHERE id = $8`,
      [account_number, company_name, contact_person, contact_email, contact_phone, credit_limit, status, id]
    );
    res.json({ success: true });
  } catch (error) {
    console.error('Error updating corporate account:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

app.delete('/api/corporate-accounts/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await pool.query('DELETE FROM pickle_corporate_accounts WHERE id = $1', [id]);
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting corporate account:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});






// Queue CSV Export
app.get('/api/export/queue-tickets', async (req, res) => {
  try {
    const { startDate, endDate, status, transactionType } = req.query;

    let sql = 'SELECT * FROM queue_tickets WHERE 1=1';
    const params = [];
    let paramIndex = 1;

    if (startDate) {
      sql += ` AND queue_date >= $${paramIndex}`;
      params.push(startDate);
      paramIndex++;
    }
    if (endDate) {
      sql += ` AND queue_date <= $${paramIndex}`;
      params.push(endDate);
      paramIndex++;
    }
    if (status && status !== 'all') {
      sql += ` AND status = $${paramIndex}`;
      params.push(status);
      paramIndex++;
    }
    if (transactionType && transactionType !== 'all') {
      sql += ` AND transaction_type = $${paramIndex}`;
      params.push(transactionType);
    }

    sql += ' ORDER BY queue_date DESC, created_at DESC';

    const result = await pool.query(sql, params);

    const headers = ['Ticket #', 'Customer Name', 'Phone', 'Transaction Type', 'Status', 'Priority', 'Window', 'Teller', 'Date', 'Created At', 'Called At', 'Completed At', 'Wait Time (s)', 'Serving Time (s)'];
    const csvRows = [headers.join(',')];

    result.rows.forEach(row => {
      const waitTime = row.called_at && row.created_at ? Math.round((new Date(row.called_at) - new Date(row.created_at)) / 1000) : '';
      const servingTime = row.completed_at && row.called_at ? Math.round((new Date(row.completed_at) - new Date(row.called_at)) / 1000) : '';
      const values = [
        row.ticket_number,
        `"${(row.customer_name || '').replace(/"/g, '""')}"`,
        row.cellphone_number,
        `"${row.transaction_type}"`,
        row.status,
        row.is_priority ? (row.priority_type || 'Yes') : 'No',
        row.teller_window || '',
        `"${(row.teller_name || '').replace(/"/g, '""')}"`,
        row.queue_date,
        row.created_at,
        row.called_at || '',
        row.completed_at || '',
        waitTime,
        servingTime
      ];
      csvRows.push(values.join(','));
    });

    const csv = csvRows.join('\n');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename=queue_tickets_${new Date().toISOString().split('T')[0]}.csv`);
    res.send(csv);
  } catch (error) {
    console.error('Queue export error:', error);
    res.status(500).json({ success: false, message: 'Failed to export queue data' });
  }
});

// Survey submission
app.post('/api/survey', async (req, res) => {
  try {
    const { name, age, sex, region, contactNumber, serviceAvailed, clientType,
            cc1, cc2, cc3, cc3Reason,
            sqd0, sqd1, sqd2, sqd3, sqd4, sqd5, sqd6, sqd7, sqd8,
            suggestions } = req.body;
    await pool.query(
      `INSERT INTO survey (name, age, sex, region, contact_number, service_availed, client_type,
        cc1, cc2, cc3, cc3_reason,
        sqd0, sqd1, sqd2, sqd3, sqd4, sqd5, sqd6, sqd7, sqd8, suggestions)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
      [name, age, sex, region, contactNumber, serviceAvailed, clientType,
       cc1, cc2, cc3, cc3Reason,
       sqd0, sqd1, sqd2, sqd3, sqd4, sqd5, sqd6, sqd7, sqd8, suggestions]
    );
    res.json({ success: true, message: 'Thank you for your feedback!' });
  } catch (error) {
    console.error('Survey error:', error);
    res.status(500).json({ success: false, message: 'Failed to submit feedback.' });
  }
});

// ==================== SPECIALIST ENDPOINTS ====================

app.get('/api/specialists', async (_req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM booking_specialists ORDER BY name ASC');
    res.json({ success: true, specialists: rows });
  } catch (error) {
    console.error('Error fetching specialists:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch specialists' });
  }
});

app.post('/api/specialists', async (req, res) => {
  try {
    const { name, email, title, imageUrl } = req.body;
    const { rows } = await pool.query(
      'INSERT INTO booking_specialists (name, email, title, image_url) VALUES ($1, $2, $3, $4) RETURNING *',
      [name, email, title, imageUrl]
    );
    res.json({ success: true, specialist: rows[0] });
  } catch (error) {
    console.error('Error creating specialist:', error);
    res.status(500).json({ success: false, message: 'Failed to create specialist' });
  }
});

app.delete('/api/specialists/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM booking_specialists WHERE id = $1', [req.params.id]);
    res.json({ success: true, message: 'Specialist deleted' });
  } catch (error) {
    console.error('Error deleting specialist:', error);
    res.status(500).json({ success: false, message: 'Failed to delete specialist' });
  }
});

// ==================== SERVICE ENDPOINTS ====================

app.get('/api/booking-services', async (_req, res) => {
  try {
    // Fetch owner courts and join with user table to get payment info
    const { rows: pickleCourts } = await pool.query(`
      SELECT p.*, 
        u.gcash_number, 
        u.paymaya_number, 
        u.bank_account, 
        u.bank_account_name,
        u.qr_code_url,
        u.payment_instructions
      FROM pickle_courts p
      LEFT JOIN users u ON p.owner_email = u.email
      WHERE p.active = true
    `);
    
    // Map pickleCourts to match ServiceModel structure and attach Cloudinary icons if available
    const mappedCourts = pickleCourts.map(c => {
      const resolvedLogo = c.logo_url && c.logo_url.trim().length > 0 ? c.logo_url.trim() : null;
      const iconUrl = resolvedLogo || (c.icon && c.icon.startsWith('http') ? c.icon : 'dYZ_');

      return {
        id: c.id, // No longer need to offset ID
        owner_email: c.owner_email,
        ownerEmail: c.owner_email,
        name: c.name,
        court_number: c.court_number || null,
        courtNumber: c.court_number || null,
        venue_name: c.venue_name || null,
        venueName: c.venue_name || null,
        logo_url: resolvedLogo,
        logoUrl: resolvedLogo,
        logo: resolvedLogo,
        description: c.description || '',
        price: c.base_price ? `PHP ${parseFloat(c.base_price).toFixed(0)}` : 'PHP 300',
        base_price: c.base_price ? parseFloat(c.base_price).toFixed(0) : '300',
        basePrice: c.base_price ? parseFloat(c.base_price).toFixed(0) : '300',
        hourly_prices: c.hourly_prices,
        hourlyPrices: c.hourly_prices,
        images: c.images || [],
        photos: c.images || [],
        day_discount_rate: c.day_discount_rate,
        is_day_discount_active: c.is_day_discount_active,
        night_discount_rate: c.night_discount_rate,
        is_night_discount_active: c.is_night_discount_active,
        address: c.address || 'Cayang, Bogo',
        facilities: parseFacilitiesHelper(c.facilities),
        icon: iconUrl,
        duration: c.duration,
        category: 'Pickleball Court',
        is_active: c.active,
        variable_prices: c.hourly_prices,
        day_start_hour: c.day_start_hour ?? 6,
        dayStartHour: c.day_start_hour ?? 6,
        night_start_hour: c.night_start_hour ?? 18,
        nightStartHour: c.night_start_hour ?? 18,
        latitude: c.latitude,
        longitude: c.longitude,
        owner_payment: {
          owner_email: c.owner_email,
          ownerEmail: c.owner_email,
          gcash_number: c.gcash_number || c.owner_payment?.gcash_number,
          paymaya_number: c.paymaya_number || c.owner_payment?.paymaya_number,
          bank_account: c.bank_account || c.owner_payment?.bank_account,
          bank_account_name: c.bank_account_name || c.owner_payment?.bank_account_name,
          qr_code_url: c.qr_code_url || c.owner_payment?.qr_code_url || c.owner_payment?.payment_qr_url,
          payment_qr_url: c.qr_code_url || c.owner_payment?.qr_code_url || c.owner_payment?.payment_qr_url,
          payment_instructions: c.payment_instructions || c.owner_payment?.payment_instructions
        },
        open_time: c.open_time || '00:00',
        close_time: c.close_time || '23:59',
        about_venue: c.about_venue || '',
        booking_policy: c.booking_policy || '',
        faq: c.faq || '',
        is_verified: c.is_verified === true,
        isVerified: c.is_verified === true
      };
    });
    
    res.json({ success: true, services: mappedCourts });
  } catch (error) {
    console.error('Error fetching services:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch services' });
  }
});

// Get unique categories
app.get('/api/booking-categories', async (_req, res) => {
  try {
    const { rows } = await pool.query('SELECT DISTINCT category FROM booking_services WHERE category IS NOT NULL ORDER BY category ASC');
    res.json({ success: true, categories: rows.map(r => r.category) });
  } catch (error) {
    console.error('Error fetching categories:', error);
    res.status(500).json({ success: false });
  }
});

app.post('/api/booking-services', async (req, res) => {
  try {
    const { name, duration, price, icon, category, base_fare, per_km_rate, is_active, variable_prices } = req.body || {};
    
    const query = 'INSERT INTO booking_services (name, duration, price, icon, category, base_fare, per_km_rate, is_active, variable_prices) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *';
    const values = [
      String(name || 'Unnamed Service'),
      String(duration || '30m'),
      String(price || 'PHP 0.00'),
      String(icon || '🚗'),
      String(category || 'Transport'),
      parseFloat(String(base_fare).replace(/[^0-9.]/g, '')) || 0,
      parseFloat(String(per_km_rate).replace(/[^0-9.]/g, '')) || 0,
      is_active !== undefined ? is_active : true,
      variable_prices ? JSON.stringify(variable_prices) : '[]'
    ];

    const { rows } = await pool.query(query, values);
    res.json({ success: true, service: rows[0] });
  } catch (error) {
    console.error('ERROR SAVING SERVICE:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// Update a clinical service
app.put('/api/booking-services/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { name, duration, price, icon, category, base_fare, per_km_rate, is_active, variable_prices } = req.body;
    
    const query = `
      UPDATE booking_services 
      SET name = $1, duration = $2, price = $3, icon = $4, category = $5, base_fare = $6, per_km_rate = $7, is_active = $8, variable_prices = $9, updated_at = CURRENT_TIMESTAMP
      WHERE id = $10 RETURNING *`;
    const values = [name, duration, price, icon, category, base_fare, per_km_rate, is_active !== undefined ? is_active : true, variable_prices ? JSON.stringify(variable_prices) : '[]', id];
    
    const { rows } = await pool.query(query, values);
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Service not found' });
    }
    res.json({ success: true, service: rows[0] });
  } catch (error) {
    console.error('Error updating service:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// Delete a clinical service
app.delete('/api/booking-services/:id', async (req, res) => {
  try {
    const { id } = req.params;
    console.log(`[Admin] Deleting service ID: ${id}`);
    await pool.query('DELETE FROM booking_services WHERE id = $1', [id]);
    res.json({ success: true, message: 'Service deleted' });
  } catch (error) {
    console.error('Error deleting service:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// ==================== PASSENGER AUTHENTICATION ENDPOINTS ====================

// Passenger Registration
app.post('/api/passenger/register', async (req, res) => {
  try {
    const { fullName, email, phoneNumber, password, photoBase64 } = req.body;
    
    if (!fullName || !phoneNumber || !password) {
      return res.status(400).json({ success: false, message: 'Please provide full name, phone number, and password' });
    }

    // Check if client/passenger with the same phone number already exists
    const checkUser = await pool.query('SELECT * FROM clients WHERE phone_number = $1', [phoneNumber]);
    if (checkUser.rows.length > 0) {
      return res.status(400).json({ success: false, message: 'Phone number already registered' });
    }

    // Insert new passenger/client
    const result = await pool.query(
      `INSERT INTO clients (full_name, phone_number, email, password, photo_url)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, full_name, phone_number, email, photo_url`,
      [fullName, phoneNumber, email || null, password, photoBase64 || null]
    );

    res.status(201).json({
      success: true,
      message: 'Account created successfully!',
      passenger: result.rows[0]
    });
  } catch (error) {
    console.error('Passenger registration error:', error);
    res.status(500).json({ success: false, message: 'Failed to create passenger account' });
  }
});

// Passenger Login
app.post('/api/passenger/login', async (req, res) => {
  try {
    const { phoneNumber, password } = req.body;
    
    if (!phoneNumber || !password) {
      return res.status(400).json({ success: false, message: 'Please provide phone number and password' });
    }

    // Retrieve passenger/client
    const { rows } = await pool.query(
      'SELECT id, full_name, phone_number, email, password FROM clients WHERE phone_number = $1',
      [phoneNumber]
    );

    if (rows.length === 0 || rows[0].password !== password) {
      return res.status(401).json({ success: false, message: 'Invalid phone number or password' });
    }

    const passenger = rows[0];
    delete passenger.password; // Do not return password to the client

    res.json({
      success: true,
      message: 'Login successful!',
      passenger
    });
  } catch (error) {
    console.error('Passenger login error:', error);
    res.status(500).json({ success: false, message: 'Failed to log in' });
  }
});

// Driver Registration
app.post('/api/driver/register', async (req, res) => {
  try {
    const { fullName, email, phoneNumber, password, vehicleModel, plateNumber, licenseNumber } = req.body;

    if (!fullName || !phoneNumber || !password || !vehicleModel || !plateNumber || !licenseNumber) {
      return res.status(400).json({ success: false, message: 'Please fill in all required fields' });
    }

    // Check if phone number is already registered in riders
    const checkPhone = await pool.query('SELECT * FROM riders WHERE phone = $1', [phoneNumber]);
    if (checkPhone.rows.length > 0) {
      return res.status(400).json({ success: false, message: 'Mobile number already registered' });
    }

    // Insert new rider (driver)
    const result = await pool.query(
      `INSERT INTO riders (name, username, password, phone, status, vehicle_type, plate_number, email, brand_model, license_number)
       VALUES ($1, $2, $3, $4, 'offline', $5, $6, $7, $5, $8)
       RETURNING id, name, username, phone, vehicle_type, plate_number, email`,
      [
        fullName,
        phoneNumber, // Use phone number as default username
        password,
        phoneNumber,
        vehicleModel,
        plateNumber,
        email || null,
        licenseNumber
      ]
    );

    res.status(201).json({
      success: true,
      message: 'Driver registration successful! You can now sign in.',
      driver: result.rows[0]
    });
  } catch (error) {
    console.error('Driver registration error:', error);
    res.status(500).json({ success: false, message: 'Failed to register driver' });
  }
});

// ==================== RIDER TRACKING ENDPOINTS ====================

// Standard rider login (by username/password)
app.post('/api/rider/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    console.log(`[Rider Login] Attempt for: ${username}`);
    const { rows } = await pool.query('SELECT * FROM riders WHERE (username = $1 OR phone = $1 OR email = $1) AND password = $2', [username, password]);
    
    if (rows.length === 0) {
      console.log(`[Rider Login] FAILED for: ${username}`);
      return res.status(401).json({ success: false, message: 'Invalid username or password' });
    }
    
    const rider = rows[0];
    console.log(`[Rider Login] SUCCESS for: ${username}`);

    // Check for active job
    const activeJob = await pool.query(
      `SELECT * FROM pickle_appointment 
       WHERE rider_id = $1 
       AND transport_status NOT IN ('completed', 'cancelled', 'unassigned')
       ORDER BY created_at DESC LIMIT 1`,
      [rider.id]
    );

    res.json({ 
      success: true, 
      rider,
      activeJob: activeJob.rows[0] || null 
    });
  } catch (error) {
    console.error('[Rider Login] Error:', error);
    res.status(500).json({ success: false });
  }
});

// Get active job for a rider (to poll/refresh)
app.get('/api/rider/active-job/:riderId', async (req, res) => {
  try {
    const { riderId } = req.params;
    const { rows } = await pool.query(
      `SELECT * FROM pickle_appointment 
       WHERE rider_id = $1 
       AND transport_status NOT IN ('completed', 'cancelled', 'unassigned')
       ORDER BY created_at DESC LIMIT 1`,
      [riderId]
    );
    res.json({ success: true, activeJob: rows[0] || null });
  } catch (error) {
    res.status(500).json({ success: false });
  }
});

// Get pending transport requests
app.get('/api/rider/requests', async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT a.*, s.base_fare, s.per_km_rate FROM pickle_appointment a
      JOIN booking_services s ON a.service_type = s.name
      WHERE s.category ILIKE 'TRANSPORT' 
      AND a.transport_status = 'unassigned'
      AND a.status NOT IN ('cancelled', 'completed')
      ORDER BY a.created_at DESC
    `);
    res.json({ success: true, requests: rows });
  } catch (error) {
    console.error('Error fetching rider requests:', error);
    res.status(500).json({ success: false });
  }
});

// Accept a request
app.post('/api/rider/accept', async (req, res) => {
  try {
    const { appointmentId, riderId } = req.body;
    
    // Atomically check if unassigned and update in one go to prevent race conditions
    const result = await pool.query(
      "UPDATE pickle_appointment SET rider_id = $1, transport_status = 'accepted', status = 'confirmed' WHERE id = $2 AND (rider_id IS NULL OR transport_status = 'unassigned') RETURNING *",
      [riderId, appointmentId]
    );

    if (result.rowCount === 0) {
      return res.status(400).json({ 
        success: false, 
        message: 'Too late! This job has already been accepted by another driver.' 
      });
    }

    res.json({ success: true, message: 'Request accepted', job: result.rows[0] });
  } catch (error) {
    console.error('Accept job error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// Update rider location
app.post('/api/rider/update-location', async (req, res) => {
  try {
    const { riderId, lat, lng } = req.body;
    await pool.query(
      'UPDATE riders SET current_lat = $1, current_lng = $2, last_updated = NOW(), status = $3 WHERE id = $4',
      [lat, lng, 'online', riderId]
    );

    // Broadcast location update to all connected admins/staff
    wsBroadcast({ 
      type: 'location_update', 
      riderId, 
      lat, 
      lng,
      timestamp: new Date()
    });

    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false });
  }
});

// Update trip status
app.post('/api/rider/update-status', async (req, res) => {
  try {
    const { appointmentId, status } = req.body; // on_way_to_pickup, arrived_at_pickup, picked_up, completed
    
    let aptStatus = 'confirmed';
    if (status === 'completed') {
      aptStatus = 'completed';
      // Credit rider balance
      const { rows: trip } = await pool.query('SELECT rider_id, total_amount FROM pickle_appointment WHERE id = $1', [appointmentId]);
      if (trip[0] && trip[0].rider_id) {
        const amount = parseFloat(trip[0].total_amount) || 0;
        await pool.query('UPDATE riders SET balance = balance + $1 WHERE id = $2', [amount, trip[0].rider_id]);
        await pool.query(
          "INSERT INTO rider_wallet_transactions (rider_id, amount, type, description) VALUES ($1, $2, 'trip_income', $3)",
          [trip[0].rider_id, amount, `Income from Trip #${appointmentId}`]
        );
      }
    }

    await pool.query(
      'UPDATE pickle_appointment SET transport_status = $1, status = $2, updated_at = NOW() WHERE id = $3',
      [status, aptStatus, appointmentId]
    );

    // Broadcast status update to all connected admins/staff
    wsBroadcast({ 
      type: 'trip_update', 
      appointmentId, 
      status,
      timestamp: new Date()
    });

    res.json({ success: true, transport_status: status });
  } catch (error) {
    res.status(500).json({ success: false });
  }
});

// SOS Emergency Alert
app.post('/api/rider/sos', async (req, res) => {
  try {
    const { tripId, riderId, lat, lng, description } = req.body;
    
    // Insert incident record
    const { rows } = await pool.query(
      `INSERT INTO trip_incidents (trip_id, rider_id, lat, lng, description, type, status) 
       VALUES ($1, $2, $3, $4, $5, 'SOS', 'pending') RETURNING *`,
      [tripId, riderId, lat, lng, description || 'Emergency SOS triggered by rider']
    );

    // Update trip status to SOS
    await pool.query('UPDATE pickle_appointment SET transport_status = $1 WHERE id = $2', ['sos', tripId]);

    // Broadcast to Admin
    wsBroadcast({
      type: 'sos_alert',
      incident: rows[0],
      timestamp: new Date()
    });

    res.json({ success: true, message: 'Emergency alert sent' });
  } catch (error) {
    console.error('[SOS] Error:', error);
    res.status(500).json({ success: false });
  }
});

// Rider Wallet & Earnings
app.get('/api/rider/messages/:tripId', async (req, res) => {
  try {
    const { tripId } = req.params;
    const { rows } = await pool.query(
      'SELECT * FROM trip_messages WHERE trip_id = $1 ORDER BY created_at ASC',
      [tripId]
    );
    res.json({ success: true, messages: rows });
  } catch (error) {
    res.status(500).json({ success: false });
  }
});

app.post('/api/rider/messages', async (req, res) => {
  try {
    const { tripId, senderType, senderId, message } = req.body;
    const { rows } = await pool.query(
      'INSERT INTO trip_messages (trip_id, sender_type, sender_id, message) VALUES ($1, $2, $3, $4) RETURNING *',
      [tripId, senderType, senderId, message]
    );

    // Broadcast message via WebSocket
    wsBroadcast({
      type: 'chat_message',
      message: rows[0]
    });

    res.json({ success: true, message: rows[0] });
  } catch (error) {
    res.status(500).json({ success: false });
  }
});

// Rider Wallet & Earnings
app.get('/api/rider/wallet/:riderId', async (req, res) => {
  try {
    const { riderId } = req.params;
    const { rows: riderRow } = await pool.query('SELECT balance FROM riders WHERE id = $1', [riderId]);
    const { rows: transactions } = await pool.query(
      "SELECT id, amount, created_at as date, type, description FROM rider_wallet_transactions WHERE rider_id = $1 ORDER BY created_at DESC LIMIT 50",
      [riderId]
    );
    res.json({ success: true, total: riderRow[0]?.balance || 0, earnings: transactions });
  } catch (error) {
    res.status(500).json({ success: false });
  }
});

// Add Funds (Top Up)
app.post('/api/rider/fund', async (req, res) => {
  const client = await pool.connect();
  try {
    const { riderId, amount } = req.body;
    await client.query('BEGIN');
    
    // Update balance
    await client.query('UPDATE riders SET balance = balance + $1 WHERE id = $2', [amount, riderId]);
    
    // Log transaction
    await client.query(
      `INSERT INTO rider_wallet_transactions (rider_id, amount, type, description) 
       VALUES ($1, $2, 'topup', $3)`,
      [riderId, amount, `Manual Top-up via Rider Portal`]
    );
    
    await client.query('COMMIT');
    res.json({ success: true, message: 'Funds added successfully' });
  } catch (error) {
    await client.query('ROLLBACK');
    res.status(500).json({ success: false });
  } finally {
    client.release();
  }
});

// Rider Trip History
app.get('/api/rider/history/:riderId', async (req, res) => {
  try {
    const { riderId } = req.params;
    const { rows: history } = await pool.query(
      "SELECT * FROM pickle_appointment WHERE rider_id = $1 AND transport_status = 'completed' ORDER BY updated_at DESC",
      [riderId]
    );
    res.json({ success: true, history });
  } catch (error) {
    res.status(500).json({ success: false });
  }
});

// Rider Inbox
app.get('/api/rider/inbox/:riderId', async (req, res) => {
  try {
    const { riderId } = req.params;
    const { rows: notifications } = await pool.query(
      "SELECT * FROM rider_notifications WHERE rider_id = $1 OR rider_id IS NULL ORDER BY created_at DESC LIMIT 50",
      [riderId]
    );
    res.json({ success: true, notifications });
  } catch (error) {
    res.status(500).json({ success: false });
  }
});

// ==================== ADMIN RIDER MANAGEMENT ENDPOINTS ====================

// Get all riders (admin)
app.get('/api/admin/riders', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM riders ORDER BY name ASC');
    res.json({ success: true, riders: rows });
  } catch (error) {
    console.error('Error fetching riders:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch riders' });
  }
});

// Add new rider (admin)
app.post('/api/admin/riders', async (req, res) => {
  try {
    const { name, username, password, email, phone, address, vehicle_type, plate_number, brand_model } = req.body;
    const { rows } = await pool.query(
      'INSERT INTO riders (name, username, password, email, phone, address, vehicle_type, plate_number, brand_model, status) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *',
      [name, username, password, email, phone, address, vehicle_type, plate_number, brand_model, 'offline']
    );
    res.json({ success: true, rider: rows[0] });
  } catch (error) {
    console.error('Error creating rider:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// Update rider (admin)
app.put('/api/admin/riders/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { name, email, phone, address, vehicle_type, plate_number, brand_model, status } = req.body;
    const { rows } = await pool.query(
      'UPDATE riders SET name = $1, email = $2, phone = $3, address = $4, vehicle_type = $5, plate_number = $6, brand_model = $7, status = $8, last_updated = NOW() WHERE id = $9 RETURNING *',
      [name, email, phone, address, vehicle_type, plate_number, brand_model, status, id]
    );
    res.json({ success: true, rider: rows[0] });
  } catch (error) {
    console.error('Error updating rider:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// Delete rider (admin)
app.delete('/api/admin/riders/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await pool.query('DELETE FROM riders WHERE id = $1', [id]);
    res.json({ success: true, message: 'Rider removed' });
  } catch (error) {
    console.error('Error deleting rider:', error);
    res.status(500).json({ success: false, message: 'Failed to delete rider' });
  }
});

// Get rider trip history
app.get('/api/admin/riders/:id/trips', async (req, res) => {
  try {
    const { id } = req.params;
    const { rows } = await pool.query(
      "SELECT * FROM pickle_appointment WHERE rider_id = $1 ORDER BY created_at DESC",
      [id]
    );
    res.json({ success: true, trips: rows });
  } catch (error) {
    res.status(500).json({ success: false });
  }
});

// ==================== CLIENTS DATABASE ====================

// Get all clients from the clients table with their stats
app.get('/api/admin/clients', async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT c.id,
        c.full_name as name,
        c.phone_number as phone,
        c.email,
        c.address,
        c.notes,
        COUNT(a.id) as total_visits,
        COALESCE(SUM(a.total_amount), 0) as total_spent,
        COALESCE(MAX(a.created_at), c.created_at) as last_visit
      FROM clients c
      LEFT FROM pickle_appointment a ON a.phone_number = c.phone_number
      GROUP BY c.id
      ORDER BY last_visit DESC
    `);
    res.json({ success: true, clients: rows });
  } catch (error) {
    console.error('Error fetching clients:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch clients' });
  }
});

// Add a new client manually
app.post('/api/admin/clients', async (req, res) => {
  try {
    const { name, phone, email, address, notes } = req.body;
    if (!phone) {
      return res.status(400).json({ success: false, message: 'Phone number is required' });
    }

    const { rows } = await pool.query(`
      INSERT INTO clients (full_name, phone_number, email, address, notes)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING *
    `, [name, phone, email, address, notes]);
    
    res.json({ success: true, client: rows[0] });
  } catch (error) {
    console.error('Error adding client:', error);
    if (error.code === '23505') { // Unique violation
      return res.status(400).json({ success: false, message: 'A client with this phone number already exists' });
    }
    res.status(500).json({ success: false, message: 'Failed to add client' });
  }
});

// Update an existing client
app.put('/api/admin/clients/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { name, phone, email, address, notes } = req.body;
    
    const { rows } = await pool.query(`
      UPDATE clients 
      SET full_name = $1, phone_number = $2, email = $3, address = $4, notes = $5, updated_at = CURRENT_TIMESTAMP
      WHERE id = $6
      RETURNING *
    `, [name, phone, email, address, notes, id]);

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Client not found' });
    }
    
    res.json({ success: true, client: rows[0] });
  } catch (error) {
    console.error('Error updating client:', error);
    if (error.code === '23505') {
      return res.status(400).json({ success: false, message: 'A client with this phone number already exists' });
    }
    res.status(500).json({ success: false, message: 'Failed to update client' });
  }
});

// Get a specific client's transaction history by phone
app.get('/api/admin/clients/:phone/history', async (req, res) => {
  try {
    let phoneParam = req.params.phone;
    let query, params;

    if (phoneParam === 'Unknown') {
      query = "SELECT * FROM pickle_appointment WHERE TRIM(phone_number) = '' OR phone_number IS NULL ORDER BY created_at DESC";
      params = [];
    } else {
      query = "SELECT * FROM pickle_appointment WHERE TRIM(phone_number) = $1 ORDER BY created_at DESC";
      params = [phoneParam];
    }

    const { rows } = await pool.query(query, params);
    res.json({ success: true, history: rows });
  } catch (error) {
    console.error('Error fetching client history:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch history' });
  }
});

// ==================== TRIP MONITORING ENDPOINTS ====================

// Get all trips (admin monitoring)
app.get('/api/admin/trips', async (req, res) => {
  try {
    const { status, date } = req.query;
    // We assume any appointment with pickup_lat is a transport trip
    let query = `
      SELECT a.*, r.name as rider_name, r.plate_number, r.vehicle_type, r.current_lat as rider_lat, r.current_lng as rider_lng FROM pickle_appointment a
      LEFT JOIN riders r ON a.rider_id = r.id
      JOIN booking_services s ON a.service_type = s.name
      WHERE s.category ILIKE 'TRANSPORT'
    `;
    const params = [];

    if (status && status !== 'all') {
      params.push(status);
      query += ` AND a.transport_status = $${params.length}`;
    }

    query += ` AND a.transport_status != 'completed' AND a.status != 'completed'`;
    query += ' ORDER BY a.created_at DESC';
    const { rows } = await pool.query(query, params);
    res.json({ success: true, trips: rows });
  } catch (error) {
    console.error('Fetch trips error:', error);
    res.status(500).json({ success: false });
  }
});

// Trip summary stats
app.get('/api/admin/trips/stats', async (req, res) => {
  try {
    const statsQuery = `
      SELECT COUNT(*) as total,
        COUNT(*) FILTER (WHERE a.transport_status = 'picked_up' OR a.transport_status = 'en_route') as ongoing,
        COUNT(*) FILTER (WHERE a.transport_status = 'completed') as completed,
        COUNT(*) FILTER (WHERE a.transport_status = 'cancelled') as cancelled,
        COUNT(*) FILTER (WHERE a.transport_status = 'sos') as sos FROM pickle_appointment a
      JOIN booking_services s ON a.service_type = s.name
      WHERE s.category ILIKE 'TRANSPORT'
    `;
    const { rows } = await pool.query(statsQuery);
    res.json({ success: true, stats: rows[0] });
  } catch (error) {
    res.status(500).json({ success: false });
  }
});

// Get trip incidents (SOS)
app.get('/api/admin/incidents', async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT i.*, a.full_name as passenger_name, r.name as rider_name, r.phone as rider_phone
      FROM trip_incidents i FROM pickle_appointment a ON i.trip_id = a.id
      JOIN riders r ON i.rider_id = r.id
      ORDER BY i.created_at DESC
    `);
    res.json({ success: true, incidents: rows });
  } catch (error) {
    console.error('Fetch incidents error:', error);
    res.status(500).json({ success: false });
  }
});

// Add timeline entry (internal helper call)
app.post('/api/admin/trips/:id/timeline', async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    await pool.query('INSERT INTO trip_timeline (trip_id, status) VALUES ($1, $2)', [id, status]);
    await pool.query('UPDATE pickle_appointment SET transport_status = $1 WHERE id = $2', [status, id]);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ success: false });
  }
});

// ==================== PATIENT TRACKING ENDPOINTS ====================

// Lookup appointment by email and reference ID
app.post('/api/patient/lookup', async (req, res) => {
  try {
    const { email, referenceId } = req.body;
    const { rows } = await pool.query(
      'SELECT * FROM pickle_appointment WHERE email = $1 AND id = $2',
      [email, referenceId]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'No appointment found with these details.' });
    }

    res.json({ success: true, appointment: rows[0] });
  } catch (error) {
    console.error('Lookup error:', error);
    res.status(500).json({ success: false, message: 'An error occurred during lookup.' });
  }
});

// Real-time tracker for clients
app.get('/api/patient/appointment/:token/tracker', async (req, res) => {
  try {
    const { token } = req.params;
    const { rows } = await pool.query(`
      SELECT a.*, r.name as rider_name, r.phone as rider_phone, 
             r.vehicle_type, r.plate_number,
             r.current_lat, r.current_lng, r.last_updated as rider_last_ping FROM pickle_appointment a
      LEFT JOIN riders r ON a.rider_id = r.id
      WHERE a.cancel_token = $1
    `, [token]);

    if (rows.length === 0) return res.status(404).json({ success: false });
    res.json({ success: true, tracking: rows[0] });
  } catch (error) {
    console.error('Tracker error:', error);
    res.status(500).json({ success: false });
  }
});

// ==================== CLINIC SETTINGS ENDPOINTS ====================

// Public GET settings
app.get('/api/settings', async (req, res) => {
  try {
    const { rows } = await pool.query("SELECT key, value FROM clinic_settings WHERE key IN ('clinic_name', 'clinic_address', 'clinic_phone', 'government_tax_rate')");
    const settings = {};
    rows.forEach(r => { settings[r.key] = r.value; });
    if (!settings.government_tax_rate) settings.government_tax_rate = '12';
    res.json({ success: true, settings });
  } catch (error) {
    console.error('Error fetching public settings:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch settings' });
  }
});

app.get('/api/admin/settings', async (_req, res) => {
  try {
    const { rows } = await pool.query('SELECT key, value FROM clinic_settings');
    const settings = {};
    rows.forEach(r => { settings[r.key] = r.value; });
    res.json({ success: true, settings });
  } catch (error) {
    console.error('Error fetching clinic settings:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch settings' });
  }
});

app.post('/api/admin/settings', async (req, res) => {
  try {
    const { settings } = req.body;
    
    let settingsArray = [];
    if (Array.isArray(settings)) {
      settingsArray = settings;
    } else if (settings && typeof settings === 'object') {
      // It might be an array of {key, value} objects but parsed as object, or a key-value map
      settingsArray = Object.entries(settings).map(([key, value]) => {
        if (value && typeof value === 'object' && 'key' in value && 'value' in value) {
          return { key: value.key, value: value.value };
        }
        return { key, value };
      });
    }

    for (const item of settingsArray) {
      const key = item.key;
      const value = item.value;
      if (key !== undefined && key !== null) {
        await pool.query(
          `INSERT INTO clinic_settings (key, value) VALUES ($1, $2)
           ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = NOW()`,
          [key, value]
        );
      }
    }
    await loadSettings();
    res.json({ success: true, message: 'Settings saved.' });
  } catch (error) {
    console.error('Error saving clinic settings:', error);
    res.status(500).json({ success: false, message: 'Failed to save settings' });
  }
});

app.post('/api/admin/test-email', async (req, res) => {
  try {
    const { settings } = req.body;
    
    const testTransporter = nodemailer.createTransport({
      host: settings.email_smtp_host,
      port: parseInt(settings.email_smtp_port || '587'),
      secure: settings.email_smtp_port === '465',
      auth: {
        user: settings.email_smtp_user,
        pass: settings.email_smtp_pass
      }
    });

    const vars = makeVars({
      full_name: 'Test Administrator',
      preferred_date: new Date().toISOString().split('T')[0],
      preferred_time: '10:00 AM',
      service_type: 'System Diagnostic',
      id: 'TEST-001',
      cancel_token: 'test-token'
    }, '#');

    // Override vars with what's in the request for preview accuracy
    vars.primary_color = settings.email_primary_color || vars.primary_color;
    vars.accent_color = settings.email_accent_color || vars.accent_color;
    vars.font_family = settings.email_font_family || vars.font_family;

    await testTransporter.sendMail({
      from: `"${getSetting('clinic_name', 'HealthCare Clinic')}" <${settings.email_smtp_user}>`,
      to: settings.email_smtp_user,
      subject: applyTemplate(settings.email_confirmation_subject, vars),
      html: applyTemplate(settings.email_confirmation_body, vars),
    });

    res.json({ success: true, message: 'Test email successfully sent to ' + settings.email_smtp_user });
  } catch (error) {
    console.error('Test email error:', error);
    res.status(500).json({ success: false, message: 'SMTP Error: ' + error.message });
  }
});

// Create clinic_settings table and seed defaults on startup
const initClinicSettings = async () => {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS clinic_settings (
      key VARCHAR(100) PRIMARY KEY,
      value TEXT,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS booking_specialists (
      id SERIAL PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      email VARCHAR(255),
      title VARCHAR(255),
      image_url TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS booking_services (
      id SERIAL PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      duration VARCHAR(50),
      price VARCHAR(50),
      icon TEXT,
      category VARCHAR(100),
      base_fare DECIMAL(10, 2) DEFAULT 0,
      per_km_rate DECIMAL(10, 2) DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Migration for existing table
  await pool.query(`ALTER TABLE booking_services ADD COLUMN IF NOT EXISTS base_fare DECIMAL(10, 2) DEFAULT 0`);
  await pool.query(`ALTER TABLE booking_services ADD COLUMN IF NOT EXISTS per_km_rate DECIMAL(10, 2) DEFAULT 0`);
  await pool.query(`ALTER TABLE booking_services ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP`);
  await pool.query(`ALTER TABLE booking_services ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true`);

  // Rider Tracking Table
  await pool.query(`
    CREATE TABLE IF NOT EXISTS riders (
      id SERIAL PRIMARY KEY,
      name VARCHAR(100),
      username VARCHAR(50) UNIQUE,
      password VARCHAR(100),
      email VARCHAR(100),
      phone VARCHAR(20),
      address TEXT,
      status VARCHAR(20) DEFAULT 'offline',
      current_lat DECIMAL(10, 8),
      current_lng DECIMAL(11, 8),
      vehicle_type VARCHAR(50),
      plate_number VARCHAR(20),
      brand_model VARCHAR(100),
      balance DECIMAL(12, 2) DEFAULT 0.00,
      last_updated TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Rider Wallet Transactions
  await pool.query(`
    CREATE TABLE IF NOT EXISTS rider_wallet_transactions (
      id SERIAL PRIMARY KEY,
      rider_id INTEGER,
      amount DECIMAL(12, 2),
      type VARCHAR(50), -- 'topup', 'trip_income', 'withdrawal'
      description TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Migration for additional rider fields
  await pool.query(`ALTER TABLE riders ADD COLUMN IF NOT EXISTS balance DECIMAL(12, 2) DEFAULT 0.00`);

  // Migration for additional rider fields
  await pool.query(`ALTER TABLE riders ADD COLUMN IF NOT EXISTS email VARCHAR(100)`);
  await pool.query(`ALTER TABLE riders ADD COLUMN IF NOT EXISTS address TEXT`);
  await pool.query(`ALTER TABLE riders ADD COLUMN IF NOT EXISTS brand_model VARCHAR(100)`);
  await pool.query(`ALTER TABLE riders ADD COLUMN IF NOT EXISTS vehicle_type VARCHAR(50)`);
  await pool.query(`ALTER TABLE riders ADD COLUMN IF NOT EXISTS plate_number VARCHAR(20)`);
  await pool.query(`ALTER TABLE riders ADD COLUMN IF NOT EXISTS license_number VARCHAR(100)`);
  
  // Migration for appointments tracking
  await pool.query(`ALTER TABLE appointments ADD COLUMN IF NOT EXISTS rider_id INTEGER`);
  await pool.query(`ALTER TABLE appointments ADD COLUMN IF NOT EXISTS transport_status VARCHAR(50) DEFAULT 'unassigned'`);
  await pool.query(`ALTER TABLE appointments ADD COLUMN IF NOT EXISTS pickup_lat DECIMAL(10, 8)`);
  await pool.query(`ALTER TABLE appointments ADD COLUMN IF NOT EXISTS pickup_lng DECIMAL(11, 8)`);
  await pool.query(`ALTER TABLE appointments ADD COLUMN IF NOT EXISTS dest_lat DECIMAL(10, 8)`);
  await pool.query(`ALTER TABLE appointments ADD COLUMN IF NOT EXISTS dest_lng DECIMAL(11, 8)`);
  await pool.query(`ALTER TABLE appointments ADD COLUMN IF NOT EXISTS total_amount DECIMAL(10, 2) DEFAULT 0`);
  
  // Trip Incidents / SOS tracking
  await pool.query(`
    CREATE TABLE IF NOT EXISTS trip_incidents (
      id SERIAL PRIMARY KEY,
      trip_id INTEGER,
      rider_id INTEGER,
      type VARCHAR(50) DEFAULT 'SOS',
      description TEXT,
      lat DECIMAL(10, 8),
      lng DECIMAL(11, 8),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      status VARCHAR(20) DEFAULT 'pending'
    )
  `);

  // Trip Timeline tracking
  await pool.query(`
    CREATE TABLE IF NOT EXISTS trip_timeline (
      id SERIAL PRIMARY KEY,
      trip_id INTEGER,
      status VARCHAR(50),
      timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
  
  // Clients Database (Persistent Client Records)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS clients (
      id SERIAL PRIMARY KEY,
      full_name VARCHAR(255),
      phone_number VARCHAR(100) UNIQUE NOT NULL,
      email VARCHAR(255),
      address TEXT,
      notes TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await pool.query(`
    ALTER TABLE clients ADD COLUMN IF NOT EXISTS password VARCHAR(255);
  `);
  
  await pool.query(`
    ALTER TABLE clients ADD COLUMN IF NOT EXISTS photo_url TEXT;
  `);

  // Migrate existing walk-in clients FROM pickle_appointment to clients table
  await pool.query(`
    INSERT INTO clients (full_name, phone_number, email)
    SELECT MAX(full_name), phone_number, MAX(email)
    FROM pickle_appointment
    WHERE phone_number IS NOT NULL AND TRIM(phone_number) != ''
    GROUP BY phone_number
    ON CONFLICT (phone_number) DO NOTHING
  `);

  
  // Seed a demo rider if none exists
  const rCheck = await pool.query('SELECT COUNT(*) FROM riders');
  if (parseInt(rCheck.rows[0].count) === 0) {
    await pool.query(`
      INSERT INTO riders (name, username, password, phone, status, vehicle_type, plate_number) 
      VALUES ('Demo Rider', 'rider1', 'rider123', '09123456789', 'online', 'Luxury White Van', 'KNG-1234')
    `);
  }

  // Seed Transport Services if they don't exist
  const sCheck = await pool.query("SELECT COUNT(*) FROM booking_services WHERE category ILIKE 'TRANSPORT'");
  if (parseInt(sCheck.rows[0].count) === 0) {
    await pool.query(`
      INSERT INTO booking_services (name, category, duration, price, base_fare, per_km_rate) VALUES
      ('Standard', 'TRANSPORT', 'Flexible', 'Varies', 50.00, 15.00),
      ('Car', 'TRANSPORT', 'Flexible', 'Varies', 100.00, 25.00),
      ('Luxury Van', 'TRANSPORT', 'Flexible', 'Varies', 250.00, 45.00)
    `);
  }

  // Migrate appointments table
  try {
    await pool.query('ALTER TABLE appointments ADD COLUMN IF NOT EXISTS specialist_id INTEGER REFERENCES booking_specialists(id)');
    await pool.query('ALTER TABLE appointments ADD COLUMN IF NOT EXISTS agent_code VARCHAR(50)');
    await pool.query('ALTER TABLE appointments ADD COLUMN IF NOT EXISTS pickup_location TEXT');
    await pool.query('ALTER TABLE appointments ADD COLUMN IF NOT EXISTS destination_location TEXT');
    await pool.query('ALTER TABLE appointments ADD COLUMN IF NOT EXISTS proof_of_payment TEXT');
    
    // Performance indexes
    await pool.query('CREATE INDEX IF NOT EXISTS idx_appointments_date ON appointments(preferred_date)');
    await pool.query('CREATE INDEX IF NOT EXISTS idx_queue_date ON queue_tickets(queue_date)');
  } catch (e) {}

  // Predefined routes and pricing tables setup
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS predefined_routes (
        id SERIAL PRIMARY KEY,
        route_name VARCHAR(255) NOT NULL,
        pickup_name TEXT NOT NULL,
        pickup_lat DECIMAL(10, 8),
        pickup_lng DECIMAL(11, 8),
        destination_name TEXT NOT NULL,
        destination_lat DECIMAL(10, 8),
        destination_lng DECIMAL(11, 8),
        radius_meters INTEGER DEFAULT 500,
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    
    await pool.query(`
      CREATE TABLE IF NOT EXISTS predefined_route_prices (
        id SERIAL PRIMARY KEY,
        route_id INTEGER REFERENCES predefined_routes(id) ON DELETE CASCADE,
        service_type VARCHAR(100) NOT NULL,
        price DECIMAL(10, 2) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(route_id, service_type)
      )
    `);

    // Seed default route "Maya, Daanbantayan to Cebu City" if none exists
    const routeCheck = await pool.query('SELECT COUNT(*) FROM predefined_routes');
    if (parseInt(routeCheck.rows[0].count) === 0) {
      const routeResult = await pool.query(`
        INSERT INTO predefined_routes (route_name, pickup_name, pickup_lat, pickup_lng, destination_name, destination_lat, destination_lng)
        VALUES (
          'Maya, Daanbantayan to Cebu City',
          'Maya Port, Daanbantayan, Cebu',
          11.266100,
          124.061300,
          'Cebu City, Cebu',
          10.315700,
          123.885400
        )
        RETURNING id
      `);
      
      const routeId = routeResult.rows[0].id;
      
      // Seed prices for Van and Car
      await pool.query(`
        INSERT INTO predefined_route_prices (route_id, service_type, price)
        VALUES ($1, 'Luxury Van', 10000.00)
      `, [routeId]);

      await pool.query(`
        INSERT INTO predefined_route_prices (route_id, service_type, price)
        VALUES ($1, 'Luxury White Van', 10000.00)
      `, [routeId]);
      
      await pool.query(`
        INSERT INTO predefined_route_prices (route_id, service_type, price)
        VALUES ($1, 'Car', 4000.00)
      `, [routeId]);

      await pool.query(`
        INSERT INTO predefined_route_prices (route_id, service_type, price)
        VALUES ($1, 'Standard', 4000.00)
      `, [routeId]);

      console.log('Seeded predefined route: Maya, Daanbantayan to Cebu City');
    }
  } catch (err) {
    console.error('Error initializing predefined routes schema:', err);
  }

  const defaults = [
    ['clinic_name',                'King\'s Tourist and Transport Services'],
    ['clinic_address',             'Cantecson, Gairan, Bogo City, Cebu'],
    ['clinic_phone',               '+63 912 345 6789'],
    ['government_tax_rate',        '12'],
    ['sms_confirmation',           'Hi {name}, your appointment at {clinic_name} is confirmed for {date} at {time}. Ref#{ref}'],
    ['sms_reminder',               'Hi {name}, reminder: Your appointment at {clinic_name} is on {date} at {time}. Ref#{ref}'],
    ['email_confirmation_subject', 'Appointment Confirmation - {clinic_name}'],
    ['email_cancellation_subject', 'Appointment Cancelled - {clinic_name}'],
    ['email_reschedule_subject',   'Appointment Rescheduled - {clinic_name}'],
    ['email_reminder_subject',     'Appointment Reminder - Tomorrow at {clinic_name}'],
    ['email_confirmation_body',    DEFAULT_CONFIRMATION_HTML],
    ['email_cancellation_body',    DEFAULT_CANCELLATION_HTML],
    ['email_reschedule_body',      DEFAULT_RESCHEDULE_HTML],
    ['email_reminder_body',        DEFAULT_REMINDER_HTML],
    ['email_smtp_host',            'smtp.gmail.com'],
    ['email_smtp_port',            '587'],
    ['email_smtp_user',            ''],
    ['email_smtp_pass',            ''],
    ['email_primary_color',        '#10b981'],
    ['email_accent_color',         '#E4FE7B'],
    ['email_font_family',          "'Inter', sans-serif"],
  ];
  for (const [key, value] of defaults) {
    await pool.query(
      `INSERT INTO clinic_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING`,
      [key, value]
    );
  }

  // One-time migration: Replace "HealthCare Clinic" if it was seeded previously
  await pool.query(`UPDATE clinic_settings SET value = 'King''s Tourist and Transport Services' WHERE key = 'clinic_name' AND value = 'HealthCare Clinic'`);
};

/* ==========================================================================
   PREDEFINED ROUTES & FIXED PRICING MODULE
   ========================================================================== */

const getDistanceMeters = (lat1, lon1, lat2, lon2) => {
  const R = 6371e3; // meters
  const φ1 = lat1 * Math.PI / 180;
  const φ2 = lat2 * Math.PI / 180;
  const Δφ = (lat2 - lat1) * Math.PI / 180;
  const Δλ = (lon2 - lon1) * Math.PI / 180;

  const a = Math.sin(Δφ/2) * Math.sin(Δφ/2) +
            Math.cos(φ1) * Math.cos(φ2) *
            Math.sin(Δλ/2) * Math.sin(Δλ/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));

  return R * c; 
};

async function getCalculatedFare({ pickupLat, pickupLng, destLat, destLng, serviceType, distanceKm, routeId }) {
  // 1. Check if specific predefined route is selected
  if (routeId) {
    const priceQuery = await pool.query(`
      SELECT p.price, r.route_name
      FROM predefined_route_prices p
      JOIN predefined_routes r ON p.route_id = r.id
      WHERE p.route_id = $1 AND r.is_active = true
      AND (
        LOWER(p.service_type) = LOWER($2) 
        OR LOWER($2) LIKE '%' || LOWER(p.service_type) || '%' 
        OR LOWER(p.service_type) LIKE '%' || LOWER($2) || '%'
      )
      LIMIT 1
    `, [routeId, serviceType]);

    if (priceQuery.rows.length > 0) {
      return { fare: parseFloat(priceQuery.rows[0].price), isPredefined: true, routeName: priceQuery.rows[0].route_name };
    }
  }

  // 2. Check if coordinates match geofenced predefined routes
  if (pickupLat && pickupLng && destLat && destLng) {
    const routesQuery = await pool.query(`
      SELECT r.*, p.price, p.service_type
      FROM predefined_routes r
      JOIN predefined_route_prices p ON r.id = p.route_id
      WHERE r.is_active = true
    `);

    const matchingRoute = routesQuery.rows.find(route => {
      const isServiceMatch = route.service_type.toLowerCase() === serviceType.toLowerCase() || 
                             serviceType.toLowerCase().includes(route.service_type.toLowerCase()) ||
                             route.service_type.toLowerCase().includes(serviceType.toLowerCase());
      if (!isServiceMatch) return false;

      const distFromOrigin = getDistanceMeters(parseFloat(pickupLat), parseFloat(pickupLng), parseFloat(route.pickup_lat), parseFloat(route.pickup_lng));
      const distToDest = getDistanceMeters(parseFloat(destLat), parseFloat(destLng), parseFloat(route.destination_lat), parseFloat(route.destination_lng));
      const radius = route.radius_meters || 500;

      return distFromOrigin <= radius && distToDest <= radius;
    });

    if (matchingRoute) {
      return { fare: parseFloat(matchingRoute.price), isPredefined: true, routeName: matchingRoute.route_name };
    }
  }

  // 3. Fallback to service base fare + per km rate
  const serviceQuery = await pool.query(`
    SELECT base_fare, per_km_rate, category
    FROM booking_services 
    WHERE LOWER(name) = LOWER($1) 
       OR LOWER($1) LIKE '%' || LOWER(name) || '%' 
       OR LOWER(name) LIKE '%' || LOWER($1) || '%'
    LIMIT 1
  `, [serviceType]);

  if (serviceQuery.rows.length > 0) {
    const service = serviceQuery.rows[0];
    if (service.category?.toUpperCase() === 'TRANSPORT') {
      const base = parseFloat(service.base_fare || 0);
      const perKm = parseFloat(service.per_km_rate || 0);
      const dist = parseFloat(distanceKm) > 0 ? parseFloat(distanceKm) : 1;
      return { fare: base + (dist * perKm), isPredefined: false };
    }
  }

  return { fare: null, isPredefined: false };
}

// Get active routes and nested prices
app.get('/api/predefined-routes', async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT r.*, 
        COALESCE(
          (
            SELECT json_agg(json_build_object('id', p.id, 'service_type', p.service_type, 'price', p.price))
            FROM predefined_route_prices p
            WHERE p.route_id = r.id
          ),
          '[]'::json
        ) as prices
      FROM predefined_routes r
      WHERE r.is_active = true
      ORDER BY r.route_name ASC
    `);
    res.json({ success: true, routes: rows });
  } catch (error) {
    console.error('Fetch predefined routes error:', error);
    res.status(500).json({ success: false, message: 'Server error fetching predefined routes' });
  }
});

// Admin: Get all routes
app.get('/api/admin/predefined-routes', async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT r.*, 
        COALESCE(
          (
            SELECT json_agg(json_build_object('id', p.id, 'service_type', p.service_type, 'price', p.price))
            FROM predefined_route_prices p
            WHERE p.route_id = r.id
          ),
          '[]'::json
        ) as prices
      FROM predefined_routes r
      ORDER BY r.id DESC
    `);
    res.json({ success: true, routes: rows });
  } catch (error) {
    console.error('Admin fetch predefined routes error:', error);
    res.status(500).json({ success: false, message: 'Server error fetching predefined routes' });
  }
});

// Admin: Create route and nested prices
app.post('/api/admin/predefined-routes', async (req, res) => {
  const client = await pool.connect();
  try {
    const { route_name, pickup_name, pickup_lat, pickup_lng, destination_name, destination_lat, destination_lng, prices, is_active } = req.body;
    
    if (!route_name || !pickup_name || !destination_name) {
      return res.status(400).json({ success: false, message: 'Please fill in route, pickup and destination names' });
    }

    await client.query('BEGIN');

    const routeRes = await client.query(`
      INSERT INTO predefined_routes (route_name, pickup_name, pickup_lat, pickup_lng, destination_name, destination_lat, destination_lng, is_active)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING *
    `, [
      route_name, 
      pickup_name, 
      pickup_lat ? parseFloat(pickup_lat) : null, 
      pickup_lng ? parseFloat(pickup_lng) : null, 
      destination_name, 
      destination_lat ? parseFloat(destination_lat) : null, 
      destination_lng ? parseFloat(destination_lng) : null, 
      is_active !== false
    ]);

    const route = routeRes.rows[0];

    if (Array.isArray(prices)) {
      for (const p of prices) {
        if (p.service_type && p.price !== undefined) {
          await client.query(`
            INSERT INTO predefined_route_prices (route_id, service_type, price)
            VALUES ($1, $2, $3)
          `, [route.id, p.service_type, parseFloat(p.price) || 0]);
        }
      }
    }

    await client.query('COMMIT');
    
    // Fetch populated
    const populated = await pool.query(`
      SELECT r.*, 
        COALESCE(
          (
            SELECT json_agg(json_build_object('id', p.id, 'service_type', p.service_type, 'price', p.price))
            FROM predefined_route_prices p
            WHERE p.route_id = r.id
          ),
          '[]'::json
        ) as prices
      FROM predefined_routes r
      WHERE r.id = $1
    `, [route.id]);

    res.json({ success: true, route: populated.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Create predefined route error:', error);
    res.status(500).json({ success: false, message: 'Server error creating predefined route' });
  } finally {
    client.release();
  }
});

// Admin: Update route and nested prices
app.put('/api/admin/predefined-routes/:id', async (req, res) => {
  const client = await pool.connect();
  try {
    const { id } = req.params;
    const { route_name, pickup_name, pickup_lat, pickup_lng, destination_name, destination_lat, destination_lng, prices, is_active } = req.body;

    if (!route_name || !pickup_name || !destination_name) {
      return res.status(400).json({ success: false, message: 'Please fill in route, pickup and destination names' });
    }

    await client.query('BEGIN');

    const routeRes = await client.query(`
      UPDATE predefined_routes 
      SET route_name = $1, pickup_name = $2, pickup_lat = $3, pickup_lng = $4, 
          destination_name = $5, destination_lat = $6, destination_lng = $7, is_active = $8
      WHERE id = $9
      RETURNING *
    `, [
      route_name, 
      pickup_name, 
      pickup_lat ? parseFloat(pickup_lat) : null, 
      pickup_lng ? parseFloat(pickup_lng) : null, 
      destination_name, 
      destination_lat ? parseFloat(destination_lat) : null, 
      destination_lng ? parseFloat(destination_lng) : null, 
      is_active !== false,
      id
    ]);

    if (routeRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Route not found' });
    }

    await client.query('DELETE FROM predefined_route_prices WHERE route_id = $1', [id]);

    if (Array.isArray(prices)) {
      for (const p of prices) {
        if (p.service_type && p.price !== undefined) {
          await client.query(`
            INSERT INTO predefined_route_prices (route_id, service_type, price)
            VALUES ($1, $2, $3)
          `, [id, p.service_type, parseFloat(p.price) || 0]);
        }
      }
    }

    await client.query('COMMIT');

    const populated = await pool.query(`
      SELECT r.*, 
        COALESCE(
          (
            SELECT json_agg(json_build_object('id', p.id, 'service_type', p.service_type, 'price', p.price))
            FROM predefined_route_prices p
            WHERE p.route_id = r.id
          ),
          '[]'::json
        ) as prices
      FROM predefined_routes r
      WHERE r.id = $1
    `, [id]);

    res.json({ success: true, route: populated.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Update predefined route error:', error);
    res.status(500).json({ success: false, message: 'Server error updating predefined route' });
  } finally {
    client.release();
  }
});

// Admin: Delete route
app.delete('/api/admin/predefined-routes/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await pool.query('DELETE FROM predefined_routes WHERE id = $1', [id]);
    res.json({ success: true, message: 'Predefined route deleted successfully' });
  } catch (error) {
    console.error('Delete predefined route error:', error);
    res.status(500).json({ success: false, message: 'Server error deleting predefined route' });
  }
});

// Pricing calculation endpoint
app.post('/api/pricing/calculate', async (req, res) => {
  try {
    const { pickupLat, pickupLng, destLat, destLng, serviceType, distanceKm, routeId } = req.body;
    
    if (!serviceType) {
      return res.status(400).json({ success: false, message: 'serviceType is required' });
    }

    const calculated = await getCalculatedFare({
      pickupLat,
      pickupLng,
      destLat,
      destLng,
      serviceType,
      distanceKm,
      routeId
    });

    if (calculated.fare !== null) {
      return res.json({
        success: true,
        fare: calculated.fare,
        isPredefined: calculated.isPredefined,
        routeName: calculated.routeName
      });
    }

    res.json({
      success: true,
      fare: 0.00,
      isPredefined: false
    });
  } catch (error) {
    console.error('Pricing calculation API error:', error);
    res.status(500).json({ success: false, message: 'Server error calculating pricing' });
  }
});

/* ==========================================================================
   CORPORATE ACCOUNTS & BILLING MODULE
   ========================================================================== */

// Get all corporate accounts
app.get('/api/corporate-accounts', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM pickle_corporate_accounts ORDER BY id DESC');
    res.json({ success: true, accounts: rows });
  } catch (error) {
    console.error('Fetch corporate accounts error:', error);
    res.status(500).json({ success: false, message: 'Server error fetching corporate accounts' });
  }
});

// Get corporate accounts dashboard summary stats
app.get('/api/corporate-accounts/dashboard-stats', async (req, res) => {
  try {
    // 1. Total Receivables (current)
    const recRes = await pool.query('SELECT COALESCE(SUM(balance), 0) as total FROM pickle_corporate_accounts');
    const totalReceivables = parseFloat(recRes.rows[0].total);

    // 2. Receivables at the end of last month (to compute trend)
    const prevRecRes = await pool.query(`
      SELECT COALESCE(SUM(debit - credit), 0) as total 
      FROM corporate_ledgers 
      WHERE date < DATE_TRUNC('month', CURRENT_DATE)
    `);
    const prevReceivables = parseFloat(prevRecRes.rows[0].total);

    let receivablesTrend = 'Stable';
    if (prevReceivables > 0) {
      const pctChange = ((totalReceivables - prevReceivables) / prevReceivables) * 100;
      receivablesTrend = `${pctChange >= 0 ? '+' : ''}${pctChange.toFixed(1)}% from last month`;
    } else if (totalReceivables > 0) {
      receivablesTrend = '+100% from last month';
    }

    // 3. Overdue Amount (pending invoices older than 30 days)
    const overdueRes = await pool.query(`
      SELECT COALESCE(SUM(amount), 0) as total,
             COUNT(DISTINCT account_id) as client_count
      FROM corporate_invoices
      WHERE status = 'pending' AND date < CURRENT_DATE - INTERVAL '30 days'
    `);
    const overdueAmount = parseFloat(overdueRes.rows[0].total);
    const overdueClients = parseInt(overdueRes.rows[0].client_count);
    const overdueTrend = `${overdueClients} client${overdueClients === 1 ? '' : 's'} overdue`;

    // 4. Collected (MTD) - payments in current month
    const collectedRes = await pool.query(`
      SELECT COALESCE(SUM(amount), 0) as total,
             COUNT(*) as count
      FROM corporate_payments
      WHERE payment_date >= DATE_TRUNC('month', CURRENT_DATE)
        AND payment_date < DATE_TRUNC('month', CURRENT_DATE) + INTERVAL '1 month'
    `);
    const collectedMtd = parseFloat(collectedRes.rows[0].total);
    const paymentsCount = parseInt(collectedRes.rows[0].count);
    const collectedTrend = `${paymentsCount} payment${paymentsCount === 1 ? '' : 's'} received MTD`;

    // 5. Avg Days
    const avgCollectionRes = await pool.query(`
      SELECT COALESCE(ROUND(AVG(p.payment_date - i.date)), 0) as avg_days
      FROM corporate_payments p
      JOIN corporate_invoices i ON p.invoice_id = i.id
      WHERE i.status = 'paid'
    `);
    const avgDays = parseInt(avgCollectionRes.rows[0].avg_days);
    const avgDaysText = `Avg. collection: ${avgDays} day${avgDays === 1 ? '' : 's'}`;

    // 6. Brackets
    const bracketsRes = await pool.query(`
      SELECT 
        COALESCE(SUM(CASE WHEN date >= CURRENT_DATE - INTERVAL '30 days' THEN amount ELSE 0 END), 0) as b1,
        COALESCE(SUM(CASE WHEN date >= CURRENT_DATE - INTERVAL '60 days' AND date < CURRENT_DATE - INTERVAL '30 days' THEN amount ELSE 0 END), 0) as b2,
        COALESCE(SUM(CASE WHEN date >= CURRENT_DATE - INTERVAL '90 days' AND date < CURRENT_DATE - INTERVAL '60 days' THEN amount ELSE 0 END), 0) as b3,
        COALESCE(SUM(CASE WHEN date < CURRENT_DATE - INTERVAL '90 days' THEN amount ELSE 0 END), 0) as b4
      FROM corporate_invoices
      WHERE status = 'pending'
    `);
    
    const b1 = parseFloat(bracketsRes.rows[0].b1);
    const b2 = parseFloat(bracketsRes.rows[0].b2);
    const b3 = parseFloat(bracketsRes.rows[0].b3);
    const b4 = parseFloat(bracketsRes.rows[0].b4);

    let maxBracketLabel = 'Current';
    let maxVal = b1;
    if (b2 > maxVal) { maxBracketLabel = '31-60 Days'; maxVal = b2; }
    if (b3 > maxVal) { maxBracketLabel = '61-90 Days'; maxVal = b3; }
    if (b4 > maxVal) { maxBracketLabel = 'Over 90 Days'; maxVal = b4; }

    res.json({
      success: true,
      stats: {
        totalReceivables,
        receivablesTrend,
        overdueAmount,
        overdueTrend,
        collectedMtd,
        collectedTrend,
        agingSummary: maxBracketLabel,
        avgCollectionDaysText: avgDaysText,
        agingBrackets: { b1, b2, b3, b4 }
      }
    });
  } catch (error) {
    console.error('Fetch dashboard stats error:', error);
    res.status(500).json({ success: false, message: 'Server error fetching dashboard stats' });
  }
});

// Create corporate account
app.post('/api/corporate-accounts', async (req, res) => {
  try {
    const { account_number, company_name, contact_person, contact_email, contact_phone, credit_limit, status } = req.body;
    
    const existing = await pool.query('SELECT id FROM pickle_corporate_accounts WHERE account_number = $1', [account_number]);
    if (existing.rows.length > 0) {
      return res.status(400).json({ success: false, message: 'Account number already exists' });
    }

    const result = await pool.query(
      `INSERT INTO pickle_corporate_accounts (account_number, company_name, contact_person, contact_email, contact_phone, credit_limit, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [account_number, company_name, contact_person, contact_email, contact_phone, credit_limit, status || 'active']
    );
    res.json({ success: true, account: result.rows[0] });
  } catch (error) {
    console.error('Create corporate account error:', error);
    res.status(500).json({ success: false, message: 'Server error creating corporate account' });
  }
});

// Update corporate account
app.put('/api/corporate-accounts/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { account_number, company_name, contact_person, contact_email, contact_phone, credit_limit, status } = req.body;
    
    const existing = await pool.query('SELECT id FROM pickle_corporate_accounts WHERE account_number = $1 AND id != $2', [account_number, id]);
    if (existing.rows.length > 0) {
      return res.status(400).json({ success: false, message: 'Account number already exists for another company' });
    }

    const result = await pool.query(
      `UPDATE pickle_corporate_accounts SET 
          account_number = $1, company_name = $2, contact_person = $3, 
          contact_email = $4, contact_phone = $5, credit_limit = $6, 
          status = $7, updated_at = NOW()
       WHERE id = $8 RETURNING *`,
      [account_number, company_name, contact_person, contact_email, contact_phone, credit_limit, status, id]
    );

    if (result.rows.length === 0) return res.status(404).json({ success: false, message: 'Account not found' });
    res.json({ success: true, account: result.rows[0] });
  } catch (error) {
    console.error('Update corporate account error:', error);
    res.status(500).json({ success: false, message: 'Server error updating corporate account' });
  }
});

// Delete corporate account
app.delete('/api/corporate-accounts/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query('DELETE FROM pickle_corporate_accounts WHERE id = $1 RETURNING id', [id]);
    if (result.rows.length === 0) return res.status(404).json({ success: false, message: 'Account not found' });
    res.json({ success: true, message: 'Account deleted successfully' });
  } catch (error) {
    console.error('Delete corporate account error:', error);
    res.status(500).json({ success: false, message: 'Server error deleting corporate account' });
  }
});

// Fetch ledger
app.get('/api/corporate-accounts/:id/ledger', async (req, res) => {
  try {
    const { id } = req.params;
    // Calculate running balance on the fly. 
    // We order by original column names in the window function to avoid ambiguity with text-casted aliases.
    const { rows } = await pool.query(
      `SELECT id, date::text as date, reference, description, debit, credit,
              SUM(debit - credit) OVER (ORDER BY corporate_ledgers.date ASC, corporate_ledgers.id ASC) as balance
       FROM corporate_ledgers 
       WHERE account_id = $1 
       ORDER BY corporate_ledgers.date ASC, corporate_ledgers.id ASC`, 
      [id]
    );
    res.json({ success: true, ledger: rows });
  } catch (error) {
    console.error('Ledger fetch error:', error);
    res.status(500).json({ success: false, message: 'Server error fetching ledger' });
  }
});

// Fetch invoices
app.get('/api/corporate-accounts/:id/invoices', async (req, res) => {
  try {
    const { id } = req.params;
    const { rows } = await pool.query('SELECT * FROM corporate_invoices WHERE account_id = $1 ORDER BY date DESC, id DESC', [id]);
    res.json({ success: true, invoices: rows });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error fetching invoices' });
  }
});

// Fetch single invoice details with line items
app.get('/api/corporate-accounts/:accountId/invoices/:invoiceId', async (req, res) => {
  try {
    const { accountId, invoiceId } = req.params;
    const invResult = await pool.query(
      'SELECT * FROM corporate_invoices WHERE id = $1 AND account_id = $2',
      [invoiceId, accountId]
    );
    if (invResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Invoice not found' });
    }
    const invoice = invResult.rows[0];

    // Fetch account info
    const accResult = await pool.query(
      'SELECT company_name, account_number, contact_person, contact_email, contact_phone FROM pickle_corporate_accounts WHERE id = $1',
      [accountId]
    );

    // Fetch line items scoped precisely to this invoice:
    // Only show trips that were specifically linked to this invoice ID.
    console.log(`Fetching line items for invoice ID: ${invoiceId}`);
    const lineItems = await pool.query(
      `SELECT id, full_name as passenger,
              preferred_date::text as date,
              preferred_time as time,
              COALESCE(pickup_location || ' → ' || destination_location, service_type) as route,
              service_type, total_amount,
              COALESCE(billing_status, 'unbilled') as billing_status,
              updated_at::text as completed_at FROM pickle_appointment
       WHERE invoice_id = $1::integer
       ORDER BY updated_at ASC`,
      [invoiceId]
    );
    console.log(`Found ${lineItems.rows.length} line items.`);

    res.json({
      success: true,
      invoice,
      account: accResult.rows[0] || {},
      lineItems: lineItems.rows
    });
  } catch (error) {
    console.error('Invoice detail error:', error);
    res.status(500).json({ success: false, message: 'Server error fetching invoice details' });
  }
});

// Fetch trips for a corporate account
app.get('/api/corporate-accounts/:id/trips', async (req, res) => {
  try {
    const { id } = req.params;
    const { rows } = await pool.query(
      `SELECT id, full_name as passenger, preferred_date::text as date, 
              COALESCE(pickup_location || ' → ' || destination_location, service_type) as route,
              total_amount as fare, COALESCE(billing_status, 'unbilled') as status FROM pickle_appointment 
       WHERE corporate_account_id = $1 
         AND LOWER(payment_method) = 'corporate'
         AND (status = 'completed' OR transport_status = 'completed')
       ORDER BY preferred_date DESC, id DESC`,
      [id]
    );
    res.json({ success: true, trips: rows });
  } catch (error) {
    console.error('Fetch trips error:', error);
    res.status(500).json({ success: false, message: 'Server error fetching trips' });
  }
});

// Generate Invoice for unbilled trips
app.post('/api/corporate-accounts/:id/invoices/generate', async (req, res) => {
  const client = await pool.connect();
  try {
    const { id } = req.params;
    await client.query('BEGIN');

    // 1. Fetch unbilled trips
    const trips = await client.query(
      `SELECT id, total_amount FROM pickle_appointment 
       WHERE corporate_account_id = $1 AND LOWER(payment_method) = 'corporate' 
       AND (status = 'completed' OR transport_status = 'completed') 
       AND COALESCE(billing_status, 'unbilled') = 'unbilled'`,
      [id]
    );

    if (trips.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'No unbilled trips to invoice' });
    }

    // 2. Calculate total amount
    const totalAmount = trips.rows.reduce((sum, trip) => sum + parseFloat(trip.total_amount || 0), 0);
    
    // Generate Invoice Number
    const invCount = await client.query('SELECT COUNT(*) FROM corporate_invoices');
    const invoiceNumber = `INV-${new Date().getFullYear()}${(parseInt(invCount.rows[0].count) + 1).toString().padStart(4, '0')}`;

    // 3. Create Invoice
    const invoiceResult = await client.query(
      `INSERT INTO corporate_invoices (account_id, invoice_number, amount, status, date, period_start, period_end)
       VALUES ($1, $2, $3, 'pending', CURRENT_DATE, CURRENT_DATE - INTERVAL '15 days', CURRENT_DATE) RETURNING *`,
      [id, invoiceNumber, totalAmount]
    );

    // 4. Update trips: mark as billed AND stamp invoice_id
    const tripIds = trips.rows.map(t => t.id);
    await client.query(
      ` FROM pickle_appointment SET billing_status = 'billed', invoice_id = $1 WHERE id = ANY($2::int[])`,
      [invoiceResult.rows[0].id, tripIds]
    );

    // 5. Add to Ledger
    await client.query(
      `INSERT INTO corporate_ledgers (account_id, date, reference, description, debit, credit)
       VALUES ($1, CURRENT_DATE, $2, $3, $4, 0)`,
      [id, invoiceNumber, `Invoice Generation ${invoiceNumber}`, totalAmount]
    );

    // 6. Update Account Balance
    await client.query(
      ` FROM pickle_corporate_accounts SET balance = balance + $1 WHERE id = $2`,
      [totalAmount, id]
    );

    await client.query('COMMIT');
    res.json({ success: true, invoice: invoiceResult.rows[0], message: 'Invoice generated successfully' });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Generate invoice error:', error);
    res.status(500).json({ success: false, message: 'Server error generating invoice' });
  } finally {
    client.release();
  }
});

// Fetch payments
app.get('/api/corporate-accounts/:id/payments', async (req, res) => {
  try {
    const { id } = req.params;
    const { rows } = await pool.query(
      `SELECT id, payment_date::text as date, reference_id as ref, method, amount, check_number, notes 
       FROM corporate_payments WHERE account_id = $1 ORDER BY payment_date DESC, id DESC`, 
      [id]
    );
    res.json({ success: true, payments: rows });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server error fetching payments' });
  }
});

// Record Payment
app.post('/api/corporate-accounts/:id/payments', async (req, res) => {
  const client = await pool.connect();
  try {
    const { id } = req.params;
    const { amount, method, reference_id, invoice_id, check_number, bank_name, notes } = req.body;
    await client.query('BEGIN');

    // 1. Create Payment Record
    const paymentResult = await client.query(
      `INSERT INTO corporate_payments (account_id, invoice_id, amount, method, payment_date, reference_id, check_number, bank_name, notes)
       VALUES ($1, $2, $3, $4, CURRENT_DATE, $5, $6, $7, $8) RETURNING *`,
      [id, invoice_id || null, amount, method || 'Bank Transfer', reference_id, check_number, bank_name, notes]
    );

    const payId = paymentResult.rows[0].id;
    const finalRefId = reference_id || `PAY-${payId}`;

    // Update the reference_id if it was null
    if (!reference_id) {
       await client.query(`UPDATE corporate_payments SET reference_id = $1 WHERE id = $2`, [finalRefId, payId]);
    }

    // 2. If tied to an invoice, mark invoice as paid
    if (invoice_id) {
      await client.query(
        `UPDATE corporate_invoices SET status = 'paid' WHERE id = $1`,
        [invoice_id]
      );
    }

    // 3. Add to Ledger (Credit)
    let description = `Payment Received - ${method || 'Bank Transfer'}`;
    if (method === 'Check') {
      description += ` (Check #${check_number || 'N/A'}, Bank: ${bank_name || 'N/A'})`;
    }
    if (notes) description += ` | Note: ${notes}`;

    await client.query(
      `INSERT INTO corporate_ledgers (account_id, date, reference, description, debit, credit)
       VALUES ($1, CURRENT_DATE, $2, $3, 0, $4)`,
      [id, finalRefId, description, amount]
    );

    // 4. Update Account Balance
    await client.query(
      ` FROM pickle_corporate_accounts SET balance = balance - $1 WHERE id = $2`,
      [amount, id]
    );

    await client.query('COMMIT');
    res.json({ success: true, payment: paymentResult.rows[0], message: 'Payment recorded successfully' });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Record payment error:', error);
    res.status(500).json({ success: false, message: 'Server error recording payment' });
  } finally {
    client.release();
  }
});

app.post('/api/corporate-accounts/:id/ledger/adjust', async (req, res) => {
  const client = await pool.connect();
  try {
    const { id } = req.params;
    const { type, amount, description, reference } = req.body;
    await client.query('BEGIN');

    const debit = type === 'debit' ? amount : 0;
    const credit = type === 'credit' ? amount : 0;
    const finalRef = reference || `ADJ-${Date.now()}`;

    // 1. Insert into Ledger
    await client.query(
      `INSERT INTO corporate_ledgers (account_id, date, reference, description, debit, credit)
       VALUES ($1, CURRENT_DATE, $2, $3, $4, $5)`,
      [id, finalRef, `Manual Adjustment: ${description}`, debit, credit]
    );

    // 2. Update Account Balance
    const balanceAdjustment = debit - credit;
    await client.query(
      `UPDATE pickle_corporate_accounts SET balance = balance + $1 WHERE id = $2`,
      [balanceAdjustment, id]
    );

    await client.query('COMMIT');
    res.json({ success: true, message: 'Adjustment recorded successfully' });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Adjustment error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  } finally {
    client.release();
  }
});

// Auto-queue: forward appointments to the queue 10 minutes before their scheduled time
const autoQueueAppointments = async () => {
  try {
    const now = new Date();
    const todayStr = now.toISOString().split('T')[0]; // 'YYYY-MM-DD'
    const currentTotalMinutes = now.getHours() * 60 + now.getMinutes();

    // Fetch today's pending/confirmed appointments
    const { rows: appointments } = await pool.query(
      `SELECT * FROM pickle_appointment WHERE preferred_date = $1 AND status IN ('pending', 'confirmed')`,
      [todayStr]
    );

    for (const appt of appointments) {
      // Parse "9:00 AM" -> total minutes since midnight
      const [timePart, period] = appt.preferred_time.split(' ');
      let [h, m] = timePart.split(':').map(Number);
      if (period === 'PM' && h !== 12) h += 12;
      if (period === 'AM' && h === 12) h = 0;
      const apptTotalMinutes = h * 60 + (m || 0);

      // Trigger 10 minutes before the appointment time
      if (currentTotalMinutes >= apptTotalMinutes - 10) {
        // Get prefix for transaction type (case-insensitive)
        const typeResult = await pool.query(
          `SELECT prefix FROM queue_transaction_types WHERE LOWER(name) = LOWER($1) AND active = true LIMIT 1`,
          [appt.service_type]
        );
        const prefix = typeResult.rows[0]?.prefix || 'GN';

        // Next ticket number for this type today
        const countResult = await pool.query(
          `SELECT COUNT(*) as count FROM queue_tickets WHERE LOWER(transaction_type) = LOWER($1) AND queue_date = CURRENT_DATE`,
          [appt.service_type]
        );
        const nextNum = parseInt(countResult.rows[0].count) + 1;
        const ticketNumber = `${prefix}-${String(nextNum).padStart(3, '0')}`;

        // Insert queue ticket
        await pool.query(
          `INSERT INTO queue_tickets (ticket_number, customer_name, cellphone_number, transaction_type, status, queue_date)
           VALUES ($1, $2, $3, $4, 'waiting', CURRENT_DATE)`,
          [ticketNumber, appt.full_name, appt.phone_number, appt.service_type]
        );

        // Mark appointment as queued to prevent re-processing
        await pool.query(
          `UPDATE pickle_appointment SET status = 'queued', updated_at = NOW() WHERE id = $1`,
          [appt.id]
        );

        console.log(`[Auto-Queue] ${appt.full_name} -> ticket ${ticketNumber} (appt #${appt.id})`);
      }
    }
  } catch (err) {
    console.error('[Auto-Queue] Error:', err.message);
  }
};

// Run every 60 seconds
setInterval(autoQueueAppointments, 60 * 1000);
// Run once 3 seconds after server starts to catch already-due appointments
setTimeout(autoQueueAppointments, 3000);

// ==================== USER AUTHENTICATION API ====================
app.post('/api/user/register', async (req, res) => {
  try {
    const { fullName, email, phoneNumber, password, role } = req.body;
    const userRole = role || 'user';
    if (!fullName || !phoneNumber || !password) {
      return res.status(400).json({ success: false, message: 'Missing required fields' });
    }
    const hashedPassword = await bcrypt.hash(password, 10);
    const { rows } = await pool.query(
      `INSERT INTO users (full_name, email, phone_number, password, role)
       VALUES ($1, $2, $3, $4, $5) RETURNING id, full_name, email, phone_number, role, gcash_number, paymaya_number, bank_account, bank_account_name`,
      [fullName, email || null, phoneNumber, hashedPassword, userRole]
    );
    res.json({ success: true, user: rows[0] });
  } catch (err) {
    console.error('User register error:', err);
    res.status(500).json({ success: false, message: 'Registration failed or email already exists' });
  }
});

app.post('/api/user/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const { rows } = await pool.query(`SELECT * FROM users WHERE email = $1`, [email]);
    if (rows.length === 0) return res.status(401).json({ success: false, message: 'Invalid credentials' });
    
    const valid = await bcrypt.compare(password, rows[0].password);
    if (!valid) return res.status(401).json({ success: false, message: 'Invalid credentials' });
    
    const user = { 
      id: rows[0].id, 
      full_name: rows[0].full_name, 
      email: rows[0].email, 
      phone_number: rows[0].phone_number, 
      role: rows[0].role,
      gcash_number: rows[0].gcash_number,
      paymaya_number: rows[0].paymaya_number,
      bank_account: rows[0].bank_account,
      bank_account_name: rows[0].bank_account_name
    };
    res.json({ success: true, user });
  } catch (err) {
    console.error('User login error:', err);
    res.status(500).json({ success: false, message: 'Login error' });
  }
});

app.post('/api/auth/google', async (req, res) => {
  try {
    const { token, role } = req.body;
    const userRole = role || 'user';
    
    let email = null;
    let name = null;

    // 1. Try verifying as Google ID Token
    try {
      const ticket = await googleClient.verifyIdToken({
        idToken: token,
        audience: '791853418225-nnsmvmfnabhqlevkevbp8549mccha2he.apps.googleusercontent.com'
      });
      const payload = ticket.getPayload();
      email = payload.email;
      name = payload.name;
    } catch (idTokenErr) {
      console.log('ID Token verification failed, checking UserInfo with access token...', idTokenErr.message);
      // 2. Fallback: verify as Google Access Token
      try {
        const userInfoRes = await axios.get('https://www.googleapis.com/oauth2/v3/userinfo', {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (userInfoRes.data && userInfoRes.data.email) {
          email = userInfoRes.data.email;
          name = userInfoRes.data.name || email.split('@')[0];
        }
      } catch (accessTokenErr) {
        console.error('AccessToken verification failed:', accessTokenErr.message);
        throw new Error('Google token could not be verified: ' + idTokenErr.message);
      }
    }

    if (!email) {
      return res.status(400).json({ success: false, message: 'Could not obtain email from Google' });
    }
    
    let { rows } = await pool.query(`SELECT * FROM users WHERE email = $1`, [email]);
    
    if (rows.length === 0) {
      const dummyPassword = await bcrypt.hash(Math.random().toString(36).slice(-8), 10);
      const insertRes = await pool.query(
        `INSERT INTO users (full_name, email, phone_number, password, role)
         VALUES ($1, $2, $3, $4, $5) RETURNING id, full_name, email, phone_number, role, gcash_number, paymaya_number, bank_account, bank_account_name`,
        [name, email, '', dummyPassword, userRole]
      );
      rows = insertRes.rows;
    }
    
    const user = { 
      id: rows[0].id, full_name: rows[0].full_name, email: rows[0].email, 
      phone_number: rows[0].phone_number, role: rows[0].role,
      gcash_number: rows[0].gcash_number, paymaya_number: rows[0].paymaya_number,
      bank_account: rows[0].bank_account, bank_account_name: rows[0].bank_account_name
    };
    res.json({ success: true, user });
  } catch (err) {
    console.error('Google auth error:', err);
    res.status(500).json({ success: false, message: 'Google authentication failed' });
  }
});

app.post('/api/auth/facebook', async (req, res) => {
  try {
    const { token, role } = req.body;
    const userRole = role || 'user';
    
    const response = await axios.get(`https://graph.facebook.com/me?fields=id,name,email&access_token=${token}`);
    const { name, email, id } = response.data;
    
    const userEmail = email || `${id}@facebook.com`;
    
    let { rows } = await pool.query(`SELECT * FROM users WHERE email = $1`, [userEmail]);
    
    if (rows.length === 0) {
      const dummyPassword = await bcrypt.hash(Math.random().toString(36).slice(-8), 10);
      const insertRes = await pool.query(
        `INSERT INTO users (full_name, email, phone_number, password, role)
         VALUES ($1, $2, $3, $4, $5) RETURNING id, full_name, email, phone_number, role, gcash_number, paymaya_number, bank_account, bank_account_name`,
        [name, userEmail, '', dummyPassword, userRole]
      );
      rows = insertRes.rows;
    }
    
    const user = { 
      id: rows[0].id, full_name: rows[0].full_name, email: rows[0].email, 
      phone_number: rows[0].phone_number, role: rows[0].role,
      gcash_number: rows[0].gcash_number, paymaya_number: rows[0].paymaya_number,
      bank_account: rows[0].bank_account, bank_account_name: rows[0].bank_account_name
    };
    res.json({ success: true, user });
  } catch (err) {
    console.error('Facebook auth error:', err);
    res.status(500).json({ success: false, message: 'Facebook authentication failed' });
  }
});

app.put('/api/user/profile/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { full_name, email, phone_number, gcash_number, paymaya_number, bank_account, bank_account_name, qr_code_url, payment_qr_url, payment_instructions } = req.body;
    const finalQrUrl = qr_code_url || payment_qr_url || '';
    const finalInstructions = payment_instructions || '';

    const { rows } = await pool.query(
      `UPDATE users 
       SET full_name = $1, email = $2, phone_number = $3, gcash_number = $4, paymaya_number = $5, bank_account = $6, bank_account_name = $7, qr_code_url = $8, payment_instructions = $9
       WHERE id = $10
       RETURNING id, full_name, email, phone_number, role, gcash_number, paymaya_number, bank_account, bank_account_name, qr_code_url, payment_instructions`,
      [full_name, email, phone_number, gcash_number, paymaya_number, bank_account, bank_account_name, finalQrUrl, finalInstructions, id]
    );

    if (email) {
      await pool.query(
        `UPDATE pickle_courts SET owner_payment = jsonb_build_object(
          'gcash_number', $1::text,
          'paymaya_number', $2::text,
          'bank_account', $3::text,
          'bank_account_name', $4::text,
          'qr_code_url', $5::text,
          'payment_qr_url', $5::text,
          'payment_instructions', $6::text
        ) WHERE owner_email = $7`,
        [gcash_number || '', paymaya_number || '', bank_account || '', bank_account_name || '', finalQrUrl, finalInstructions, email]
      ).catch(() => {});
    }
    
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    
    res.json({ success: true, user: rows[0] });
  } catch (err) {
    console.error('Profile update error:', err);
    res.status(500).json({ success: false, message: 'Profile update failed' });
  }
});

app.get('/api/user/bookings/:email', async (req, res) => {
  try {
    const { email } = req.params;
    console.log(`[GET] /api/user/bookings/${email}`);
    const { rows } = await pool.query(
      `SELECT a.id, a.full_name, a.phone_number, a.email, a.service_type,
              a.preferred_date, a.preferred_time, a.notes, a.status,
              a.created_at, a.updated_at, a.cancel_token, a.cancellation_reason,
              a.specialist_id, a.agent_code, a.total_amount, a.payment_method,
              a.billing_status, a.invoice_id,
              CASE WHEN a.proof_of_payment IS NOT NULL AND LENGTH(a.proof_of_payment) > 1000 THEN CASE WHEN a.proof_of_payment LIKE 'REF:%|%' THEN TRIM(SPLIT_PART(a.proof_of_payment, '|', 1)) ELSE NULL END ELSE a.proof_of_payment END as proof_of_payment,
              a.is_open_play, a.open_play_max_players, a.open_play_price,
              a.open_play_instructions, a.open_play_payment_details, a.open_play_type,
              a.is_open_challenge, a.challenge_type, a.host_tandem_name, a.challenge_description,
              a.is_assume, a.assume_price, a.assume_notes,
              a.preferred_date as appointment_date, a.preferred_time as appointment_time, c.address as court_address, c.latitude as court_lat, c.longitude as court_lng,
       req.challenger_name as accepted_challenger_name
       FROM pickle_appointment a 
       LEFT JOIN pickle_courts c ON a.service_type = c.name 
       LEFT JOIN pickle_challenge_requests req ON a.id = req.appointment_id AND req.status = 'accepted'
       WHERE a.email = $1

       UNION

       SELECT a.*, a.preferred_date as appointment_date, a.preferred_time as appointment_time, c.address as court_address, c.latitude as court_lat, c.longitude as court_lng,
       req.challenger_name as accepted_challenger_name
       FROM pickle_appointment a 
       LEFT JOIN pickle_courts c ON a.service_type = c.name 
       INNER JOIN pickle_open_play_participants p ON a.id = p.appointment_id
       LEFT JOIN pickle_challenge_requests req ON a.id = req.appointment_id AND req.status = 'accepted'
       WHERE p.user_email = $1 AND (p.status IS NULL OR p.status != 'rejected')
       
       ORDER BY appointment_date DESC, appointment_time DESC`,
      [email]
    );
    console.log(`Returned ${rows.length} bookings for ${email}.`);
    res.json({ success: true, bookings: rows });
  } catch (err) {
    console.error('Fetch bookings error:', err);
    res.status(500).json({ success: false, message: 'Failed to fetch bookings' });
  }
});

// Helper to notify booking assistants of a newly opened slot
const notifyBookingAssistants = async (courtName, date, time) => {
  try {
    const { rows } = await pool.query(
      `SELECT * FROM pickle_booking_assistants 
       WHERE is_active = TRUE
       AND (expires_at IS NULL OR expires_at >= CURRENT_TIMESTAMP)
       AND (preferred_date IS NULL OR preferred_date::date = $1::date)
       AND (court_preference = 'Any' OR court_preference = $2)
       AND ($3::time >= preferred_time_start AND $3::time < preferred_time_end)`
      , [date, courtName, time]
    );

    for (const assistant of rows) {
      const actionData = JSON.stringify([{ court: courtName, date: date, time: time }]);
      const nowStr = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
      await pool.query(
        `INSERT INTO pickle_notifications (user_email, sender_email, title, message, action_data)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          assistant.user_email, 
          'system@bookingassistant.com', 
          'Quick Booking Alert!', 
          `Good news! A slot opened up for ${courtName} on ${date} at ${time}. Book it now! (as of ${nowStr})`,
          actionData
        ]
      );
    }
  } catch (error) {
    console.error('Error notifying booking assistants:', error);
  }
};

// Schedule a daily morning cron job at 6:00 AM to send booking summaries
cron.schedule('0 6 * * *', async () => {
  console.log('Running daily booking assistant summary...');
  try {
    const { rows: assistants } = await pool.query(
      `SELECT * FROM pickle_booking_assistants WHERE is_active = TRUE AND (expires_at IS NULL OR expires_at >= CURRENT_TIMESTAMP)`
    );

    for (const assistant of assistants) {
      const { user_email, preferred_date, preferred_time_start, preferred_time_end, court_preference } = assistant;
      
      const datesToCheck = [];
      if (preferred_date) {
        datesToCheck.push(new Date(preferred_date).toISOString().split('T')[0]);
      } else {
        for (let i = 0; i < 7; i++) {
          const date = new Date();
          date.setDate(date.getDate() + i);
          datesToCheck.push(date.toISOString().split('T')[0]);
        }
      }

      let courtsToCheck = [];
      if (court_preference && court_preference !== 'Any') {
        courtsToCheck.push(court_preference);
      } else {
        const { rows: courts } = await pool.query(`SELECT name FROM pickle_courts`);
        courtsToCheck = courts.map(c => c.name);
      }

      let availableSlotsData = [];
      for (const date of datesToCheck) {
        for (const court of courtsToCheck) {
          const { rows: appointments } = await pool.query(
            `SELECT preferred_time FROM pickle_appointment 
             WHERE service_type = $1 AND preferred_date::date = $2::date 
             AND status NOT IN ('cancelled', 'completed')`,
            [court, date]
          );

          const bookedTimes = appointments.map(a => a.preferred_time);
          const startHour = parseInt(preferred_time_start.split(':')[0]);
          const endHour = parseInt(preferred_time_end.split(':')[0]);

          for (let hour = startHour; hour < endHour; hour++) {
            const timeStr = `${hour.toString().padStart(2, '0')}:00`;
            if (!bookedTimes.includes(timeStr) && !bookedTimes.includes(`${timeStr}:00`)) {
              availableSlotsData.push({ date: date, court: court, time: timeStr, hour: hour });
            }
          }
        }
      }

      if (availableSlotsData.length > 0) {
        const availableSlots = availableSlotsData.map(s => `• ${new Date(s.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} at ${s.hour > 12 ? s.hour - 12 : s.hour}:00 ${s.hour >= 12 ? 'PM' : 'AM'} (${s.court})`);
        const nowStr = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
        const summary = `Here are the available slots matching your preferences as of ${nowStr}:\n\n` + availableSlots.slice(0, 10).join('\n') + (availableSlots.length > 10 ? `\n...and ${availableSlots.length - 10} more.` : '');
        
        await pool.query(
          `DELETE FROM pickle_notifications WHERE user_email = $1 AND title = 'Daily Booking Summary'`,
          [user_email]
        );
        await pool.query(
          `INSERT INTO pickle_notifications (user_email, sender_email, title, message, action_data)
           VALUES ($1, $2, $3, $4, $5)`,
          [user_email, 'system@bookingassistant.com', 'Daily Booking Summary', summary, JSON.stringify(availableSlotsData.slice(0, 20))]
        );
      }
    }
  } catch (error) {
    console.error('Error in daily booking summary cron job:', error);
  }
});

// Endpoint to manually trigger the daily summary for testing purposes
app.get('/api/test-summary', async (req, res) => {
  console.log('Manually triggering daily booking assistant summary...');
  try {
    const { rows: assistants } = await pool.query(
      `SELECT * FROM pickle_booking_assistants WHERE is_active = TRUE AND (expires_at IS NULL OR expires_at >= CURRENT_TIMESTAMP)`
    );

    for (const assistant of assistants) {
      const { user_email, preferred_date, preferred_time_start, preferred_time_end, court_preference } = assistant;
      
      const datesToCheck = [];
      if (preferred_date) {
        datesToCheck.push(new Date(preferred_date).toISOString().split('T')[0]);
      } else {
        for (let i = 0; i < 7; i++) {
          const date = new Date();
          date.setDate(date.getDate() + i);
          datesToCheck.push(date.toISOString().split('T')[0]);
        }
      }

      let courtsToCheck = [];
      if (court_preference && court_preference !== 'Any') {
        courtsToCheck.push(court_preference);
      } else {
        const { rows: courts } = await pool.query(`SELECT name FROM pickle_courts`);
        courtsToCheck = courts.map(c => c.name);
      }

      let availableSlotsData = [];
      for (const date of datesToCheck) {
        for (const court of courtsToCheck) {
          const { rows: appointments } = await pool.query(
            `SELECT preferred_time FROM pickle_appointment 
             WHERE service_type = $1 AND preferred_date::date = $2::date 
             AND status NOT IN ('cancelled', 'completed')`,
            [court, date]
          );

          const bookedTimes = appointments.map(a => a.preferred_time);
          const startHour = parseInt(preferred_time_start.split(':')[0]);
          const endHour = parseInt(preferred_time_end.split(':')[0]);

          for (let hour = startHour; hour < endHour; hour++) {
            const timeStr = `${hour.toString().padStart(2, '0')}:00`;
            if (!bookedTimes.includes(timeStr) && !bookedTimes.includes(`${timeStr}:00`)) {
              availableSlotsData.push({ date: date, court: court, time: timeStr, hour: hour });
            }
          }
        }
      }

      if (availableSlotsData.length > 0) {
        const availableSlots = availableSlotsData.map(s => `• ${new Date(s.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} at ${s.hour > 12 ? s.hour - 12 : s.hour}:00 ${s.hour >= 12 ? 'PM' : 'AM'} (${s.court})`);
        const nowStr = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
        const summary = `Here are the available slots matching your preferences as of ${nowStr}:\n\n` + availableSlots.slice(0, 10).join('\n') + (availableSlots.length > 10 ? `\n...and ${availableSlots.length - 10} more.` : '');
        
        await pool.query(
          `DELETE FROM pickle_notifications WHERE user_email = $1 AND title = 'Daily Booking Summary'`,
          [user_email]
        );
        await pool.query(
          `INSERT INTO pickle_notifications (user_email, sender_email, title, message, action_data)
           VALUES ($1, $2, $3, $4, $5)`,
          [user_email, 'system@bookingassistant.com', 'Daily Booking Summary', summary, JSON.stringify(availableSlotsData.slice(0, 20))]
        );
      }
    }
    res.json({ success: true, message: 'Summary generated successfully' });
  } catch (error) {
    console.error('Error in daily booking summary manual trigger:', error);
    res.status(500).json({ success: false, message: 'Failed to generate summary' });
  }
});

app.get('/api/user/booking-assistant/trigger/:email', async (req, res) => {
  try {
    const { email } = req.params;
    const { rows: assistants } = await pool.query(
      `SELECT * FROM pickle_booking_assistants WHERE is_active = TRUE AND user_email = $1 AND (expires_at IS NULL OR expires_at >= CURRENT_TIMESTAMP)`,
      [email]
    );

    if (assistants.length === 0) {
      return res.json({ success: false, message: 'No active booking assistant found for this user.' });
    }

    for (const assistant of assistants) {
      const { user_email, preferred_date, preferred_time_start, preferred_time_end, court_preference } = assistant;
      
      const datesToCheck = [];
      if (preferred_date) {
        datesToCheck.push(new Date(preferred_date).toISOString().split('T')[0]);
      } else {
        for (let i = 0; i < 7; i++) {
          const date = new Date();
          date.setDate(date.getDate() + i);
          datesToCheck.push(date.toISOString().split('T')[0]);
        }
      }

      let courtsToCheck = [];
      if (court_preference && court_preference !== 'Any') {
        courtsToCheck.push(court_preference);
      } else {
        const { rows: courts } = await pool.query(`SELECT name FROM pickle_courts`);
        courtsToCheck = courts.map(c => c.name);
      }

      let availableSlotsData = [];
      for (const date of datesToCheck) {
        for (const court of courtsToCheck) {
          const { rows: appointments } = await pool.query(
            `SELECT preferred_time FROM pickle_appointment 
             WHERE service_type = $1 AND preferred_date::date = $2::date 
             AND status NOT IN ('cancelled', 'completed')`,
            [court, date]
          );

          const bookedTimes = appointments.map(a => a.preferred_time);
          const startHour = parseInt(preferred_time_start.split(':')[0]);
          const endHour = parseInt(preferred_time_end.split(':')[0]);

          for (let hour = startHour; hour < endHour; hour++) {
            const timeStr = `${hour.toString().padStart(2, '0')}:00`;
            if (!bookedTimes.includes(timeStr) && !bookedTimes.includes(`${timeStr}:00`)) {
              availableSlotsData.push({ date: date, court: court, time: timeStr, hour: hour });
            }
          }
        }
      }

      if (availableSlotsData.length > 0) {
        const availableSlots = availableSlotsData.map(s => `• ${new Date(s.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} at ${s.hour > 12 ? s.hour - 12 : s.hour}:00 ${s.hour >= 12 ? 'PM' : 'AM'} (${s.court})`);
        const nowStr = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
        const summary = `Here are the available slots matching your preferences as of ${nowStr}:\n\n` + availableSlots.slice(0, 10).join('\n') + (availableSlots.length > 10 ? `\n...and ${availableSlots.length - 10} more.` : '');
        
        await pool.query(
          `DELETE FROM pickle_notifications WHERE user_email = $1 AND title = 'Daily Booking Summary'`,
          [user_email]
        );
        await pool.query(
          `INSERT INTO pickle_notifications (user_email, sender_email, title, message)
           VALUES ($1, $2, $3, $4)`,
          [user_email, 'system@bookingassistant.com', 'Daily Booking Summary', summary]
        );

        // Send push notification via FCM
        try {
          const { rows: tokens } = await pool.query(
            `SELECT fcm_token FROM pickle_fcm_tokens WHERE user_email = $1`,
            [user_email]
          );
          if (tokens.length > 0 && global.firebaseAdmin) {
            const tokenList = tokens.map(t => t.fcm_token);
            await global.firebaseAdmin.messaging().sendEachForMulticast({
              tokens: tokenList,
              notification: {
                title: 'Daily Booking Summary',
                body: 'Your Booking Assistant has found available slots! Tap to view.'
              }
            });
            console.log(`Push notification sent to ${user_email} (${tokenList.length} devices)`);
          }
        } catch (fcmErr) {
          console.error('FCM Push Notification error:', fcmErr);
        }
      }
    }
    res.json({ success: true, message: 'Summary generated successfully' });
  } catch (error) {
    console.error('Error in user booking summary manual trigger:', error);
    res.status(500).json({ success: false, message: 'Failed to generate summary' });
  }
});

// Cancel a user booking
app.post('/api/user/bookings/cancel', async (req, res) => {
  try {
    const { bookingId, email } = req.body;
    
    // First check if the user is the host
    const hostCheck = await pool.query(
      `SELECT * FROM pickle_appointment WHERE id = $1 AND email = $2`,
      [bookingId, email]
    );

    if (hostCheck.rows.length > 0) {
      const booking = hostCheck.rows[0];
      if (booking.status === 'cancelled' || booking.status === 'completed') {
        return res.status(400).json({ success: false, message: `Booking is already ${booking.status}` });
      }

      // Cancel the booking
      await pool.query(
        `UPDATE pickle_appointment SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
        [bookingId]
      );

      // Notify any matching booking assistants
      if (typeof notifyBookingAssistants === 'function') {
        notifyBookingAssistants(booking.service_type, booking.preferred_date, booking.preferred_time);
      }

      return res.json({ success: true, message: 'Booking cancelled successfully' });
    }

    // User is not the host. Check if they are a participant (Open Play / Open Challenge)
    const partCheck = await pool.query(
      `SELECT * FROM pickle_open_play_participants WHERE appointment_id = $1 AND user_email = $2`,
      [bookingId, email]
    );

    if (partCheck.rows.length > 0) {
      // User is a participant. Withdraw them.
      await pool.query('BEGIN');
      try {
        await pool.query(
          `DELETE FROM pickle_open_play_participants WHERE appointment_id = $1 AND user_email = $2`,
          [bookingId, email]
        );
        // If it was a challenge, set their request status to withdrawn
        await pool.query(
          `UPDATE pickle_challenge_requests SET status = 'withdrawn' WHERE appointment_id = $1 AND challenger_email = $2`,
          [bookingId, email]
        );
        await pool.query('COMMIT');
        return res.json({ success: true, message: 'Successfully withdrawn from the activity' });
      } catch (e) {
        await pool.query('ROLLBACK');
        throw e;
      }
    }

    return res.status(404).json({ success: false, message: 'Booking not found or unauthorized' });
  } catch (err) {
    console.error('Cancel booking error:', err);
    res.status(500).json({ success: false, message: 'Failed to cancel booking' });
  }
});

// Create booking assistant request
app.post('/api/user/fcm-token', async (req, res) => {
  const { email, token } = req.body;
  if (!email || !token) return res.status(400).json({ success: false, message: 'Missing email or token' });

  try {
    await pool.query(
      `INSERT INTO pickle_fcm_tokens (user_email, fcm_token) 
       VALUES ($1, $2) 
       ON CONFLICT (user_email, fcm_token) DO NOTHING`,
      [email, token]
    );
    res.json({ success: true, message: 'Token saved' });
  } catch (error) {
    console.error('Error saving FCM token:', error);
    res.status(500).json({ success: false, message: 'Failed to save token' });
  }
});

app.post('/api/user/booking-assistant', async (req, res) => {
  try {
    const { email, preferredDate, preferredTimeStart, preferredTimeEnd, courtPreference, paymentReference } = req.body;
    
    if (!email || !preferredTimeStart || !preferredTimeEnd || !paymentReference) {
      return res.status(400).json({ success: false, message: 'Missing required fields' });
    }

    const result = await pool.query(
      `INSERT INTO pickle_booking_assistants 
       (user_email, preferred_date, preferred_time_start, preferred_time_end, court_preference, payment_reference, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP + INTERVAL '30 days') RETURNING *`,
      [email, preferredDate || null, preferredTimeStart, preferredTimeEnd, courtPreference || 'Any', paymentReference]
    );

    res.json({ success: true, assistant: result.rows[0], message: 'Booking Assistant activated!' });
  } catch (err) {
    console.error('Booking assistant creation error:', err);
    res.status(500).json({ success: false, message: 'Failed to activate Booking Assistant' });
  }
});

app.get('/api/owner/bookings/:email', async (req, res) => {
  try {
    const { email } = req.params;
    const { rows } = await pool.query(
      `SELECT a.id, a.full_name, a.phone_number, a.email, a.service_type,
              a.preferred_date, a.preferred_time, a.notes, a.status,
              a.created_at, a.updated_at, a.cancel_token, a.cancellation_reason,
              a.specialist_id, a.agent_code, a.total_amount, a.payment_method,
              a.billing_status, a.invoice_id,
              CASE WHEN a.proof_of_payment IS NOT NULL AND LENGTH(a.proof_of_payment) > 1000 THEN CASE WHEN a.proof_of_payment LIKE 'REF:%|%' THEN TRIM(SPLIT_PART(a.proof_of_payment, '|', 1)) ELSE NULL END ELSE a.proof_of_payment END as proof_of_payment,
              a.is_open_play, a.open_play_max_players, a.open_play_price,
              a.open_play_instructions, a.open_play_payment_details, a.open_play_type,
              a.is_open_challenge, a.challenge_type, a.host_tandem_name, a.challenge_description,
              a.is_assume, a.assume_price, a.assume_notes,
              a.preferred_date as appointment_date, a.preferred_time as appointment_time,
              COALESCE(c.venue_name, c.name) as venue_name, c.name as court_name, c.owner_email as owner_email
       FROM pickle_appointment a
      JOIN pickle_courts c ON (LOWER(TRIM(a.service_type)) = LOWER(TRIM(c.name)) OR a.specialist_id = c.id)
      WHERE LOWER(TRIM(c.owner_email)) = LOWER(TRIM($1))
        AND a.status != 'held'
        AND LOWER(TRIM(COALESCE(a.full_name, ''))) != 'temporary hold'
       ORDER BY a.preferred_date DESC, a.preferred_time DESC`,
      [email]
    );
    res.json({ success: true, bookings: rows });
  } catch (err) {
    console.error('Fetch owner bookings error:', err);
    res.status(500).json({ success: false, message: 'Failed to fetch owner bookings' });
  }
});

// Block a slot for maintenance or offline booking
app.post('/api/owner/slots/block', async (req, res) => {
  try {
    const { ownerEmail, courtName, date, time, playerName, blockReason } = req.body;
    
    const blockName = playerName && playerName.trim() !== '' 
      ? `Offline Booking: ${playerName.trim()}` 
      : (blockReason && blockReason.trim() !== '' ? blockReason.trim() : 'Out of Order');

    await pool.query(
      `INSERT INTO pickle_appointment (full_name, phone_number, email, service_type, preferred_date, preferred_time, status)
       VALUES ($1, '00000000000', $2, $3, $4, $5, 'blocked')`,
      [blockName, ownerEmail, courtName, date, time]
    );
    
    res.json({ success: true, message: 'Slot blocked successfully' });
  } catch (err) {
    console.error('Block slot error:', err);
    res.status(500).json({ success: false, message: 'Failed to block slot' });
  }
});

// Unblock a slot
app.post('/api/owner/slots/unblock', async (req, res) => {
  try {
    const { courtName, date, time } = req.body;
    
    await pool.query(
      `DELETE FROM pickle_appointment 
       WHERE service_type = $1 AND preferred_date = $2 AND preferred_time = $3 AND status = 'blocked'`,
      [courtName, date, time]
    );
    
    res.json({ success: true, message: 'Slot unblocked successfully' });
  } catch (err) {
    console.error('Unblock slot error:', err);
    res.status(500).json({ success: false, message: 'Failed to unblock slot' });
  }
});

// Cancel a reservation
app.post('/api/owner/appointments/cancel', async (req, res) => {
  try {
    const { bookingId, appointmentId, courtName, date, time } = req.body;
    const bId = bookingId || appointmentId;
    
    if (bId) {
      // If it's a temporary hold, delete it completely so no ghost row remains
      const delHeld = await pool.query(
        `DELETE FROM pickle_appointment WHERE id = $1 AND status = 'held' RETURNING service_type, preferred_date, preferred_time`,
        [bId]
      );
      if (delHeld.rows.length === 0) {
        const result = await pool.query(
          `UPDATE pickle_appointment 
           SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP
           WHERE id = $1 AND status != 'cancelled'
           RETURNING service_type, preferred_date, preferred_time`,
          [bId]
        );
        if (result.rows.length > 0 && typeof notifyBookingAssistants === 'function') {
          const row = result.rows[0];
          notifyBookingAssistants(row.service_type, row.preferred_date, row.preferred_time);
        }
      }
    } else if (courtName && date && time) {
      // Delete any temporary hold on this slot
      await pool.query(
        `DELETE FROM pickle_appointment
         WHERE LOWER(TRIM(service_type)) = LOWER(TRIM($1)) AND preferred_date::date = $2::date AND LOWER(TRIM(preferred_time)) = LOWER(TRIM($3)) AND status = 'held'`,
        [courtName, date, time]
      );
      await pool.query(
        `UPDATE pickle_appointment 
         SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP
         WHERE LOWER(TRIM(service_type)) = LOWER(TRIM($1)) AND preferred_date::date = $2::date AND LOWER(TRIM(preferred_time)) = LOWER(TRIM($3)) AND status != 'cancelled' AND status != 'blocked'`,
        [courtName, date, time]
      );
      if (typeof notifyBookingAssistants === 'function') {
        notifyBookingAssistants(courtName, date, time);
      }
    }

    res.json({ success: true, message: 'Reservation cancelled successfully' });
  } catch (err) {
    console.error('Cancel reservation error:', err);
    res.status(500).json({ success: false, message: 'Failed to cancel reservation' });
  }
});

// Verify & Confirm a reservation
app.post('/api/owner/appointments/confirm', async (req, res) => {
  try {
    const { bookingId, appointmentId, courtName, date, time } = req.body;
    const bId = bookingId || appointmentId;
    
    if (bId) {
      await pool.query(
        `UPDATE pickle_appointment 
         SET status = 'confirmed', updated_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [bId]
      );
    } else if (courtName && date && time) {
      await pool.query(
        `UPDATE pickle_appointment 
         SET status = 'confirmed', updated_at = CURRENT_TIMESTAMP
         WHERE service_type = $1 AND preferred_date = $2 AND preferred_time = $3`,
        [courtName, date, time]
      );
    }

    res.json({ success: true, message: 'Reservation verified and confirmed successfully' });
  } catch (err) {
    console.error('Confirm reservation error:', err);
    res.status(500).json({ success: false, message: 'Failed to confirm reservation' });
  }
});


// ==================== PICKLE COURTS API ====================

pool.query('ALTER TABLE pickle_courts ADD COLUMN IF NOT EXISTS logo_url TEXT').catch(() => {});
pool.query('ALTER TABLE pickle_courts ADD COLUMN IF NOT EXISTS day_discount_rate NUMERIC').catch(() => {});
pool.query('ALTER TABLE pickle_courts ADD COLUMN IF NOT EXISTS is_day_discount_active BOOLEAN DEFAULT false').catch(() => {});
pool.query('ALTER TABLE pickle_courts ADD COLUMN IF NOT EXISTS night_discount_rate NUMERIC').catch(() => {});
pool.query('ALTER TABLE pickle_courts ADD COLUMN IF NOT EXISTS is_night_discount_active BOOLEAN DEFAULT false').catch(() => {});

pool.query('ALTER TABLE pickle_courts ADD COLUMN IF NOT EXISTS day_start_hour INT DEFAULT 6').catch(() => {});
pool.query('ALTER TABLE pickle_courts ADD COLUMN IF NOT EXISTS night_start_hour INT DEFAULT 18').catch(() => {});

pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS qr_code_url TEXT').catch(() => {});
pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS payment_instructions TEXT').catch(() => {});


pool.query('ALTER TABLE pickle_courts ADD COLUMN IF NOT EXISTS booking_policy TEXT').catch(() => {});
pool.query('ALTER TABLE pickle_courts ADD COLUMN IF NOT EXISTS about_venue TEXT').catch(() => {});
pool.query('ALTER TABLE pickle_courts ADD COLUMN IF NOT EXISTS faq TEXT').catch(() => {});

app.post('/api/courts', async (req, res) => {
  try {
    const { 
      name, ownerEmail, duration, description, 
      basePrice, hourlyPrices, address, facilities, courtNumber,
      latitude, longitude, openTime, closeTime,
      venue_name, venueName, venue,
      logoUrl, images, photos,
      dayDiscountRate, isDayDiscountActive,
      nightDiscountRate, isNightDiscountActive,
      bookingPolicy, aboutVenue, faq,
      day_start_hour, dayStartHour, day_start, dayStart,
      night_start_hour, nightStartHour, night_start, nightStart
    } = req.body;
    
    const finalOpenTime = openTime || req.body.open_time || '00:00';
    const finalCloseTime = closeTime || req.body.close_time || '23:59';
    const finalCourtNumber = courtNumber || req.body.court_number || null;
    const finalVenueName = venue_name || venueName || venue || '';
    const finalImages = images || photos || [];
    const finalDayStart = day_start_hour !== undefined ? day_start_hour : (dayStartHour !== undefined ? dayStartHour : (day_start !== undefined ? day_start : (dayStart !== undefined ? dayStart : 6)));
    const finalNightStart = night_start_hour !== undefined ? night_start_hour : (nightStartHour !== undefined ? nightStartHour : (night_start !== undefined ? night_start : (nightStart !== undefined ? nightStart : 18)));

    const result = await pool.query(
      `INSERT INTO pickle_courts 
        (name, owner_email, duration, description, active, base_price, hourly_prices, address, facilities, 
court_number, latitude, longitude, open_time, close_time, venue_name, logo_url, images, day_discount_rate, is_day_discount_active, 
night_discount_rate, is_night_discount_active, booking_policy, about_venue, faq, day_start_hour, night_start_hour) 
       VALUES ($1, $2, $3, $4, true, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25) RETURNING *`,
      [
        name, ownerEmail, duration || 30, description || '', 
        basePrice || 0, hourlyPrices ? JSON.stringify(hourlyPrices) : null, 
        address || '', facilities !== undefined ? (typeof facilities === 'string' ? facilities : JSON.stringify(facilities)) : '[]', finalCourtNumber, latitude || null, longitude || null,
        finalOpenTime, finalCloseTime,
        finalVenueName, logoUrl || null, JSON.stringify(finalImages),
        dayDiscountRate || 0, isDayDiscountActive || false,
        nightDiscountRate || 0, isNightDiscountActive || false,
        bookingPolicy || '', aboutVenue || '', faq || '',
        parseInt(finalDayStart) || 6, parseInt(finalNightStart) || 18
      ]
    );
    res.status(201).json({ success: true, court: result.rows[0] });
  } catch (error) {
    console.error('Error adding court:', error);
    if (error.code === '23505') {
      return res.status(400).json({ success: false, message: 'A court with this Name and Court Number already exists.' });
    }
    res.status(500).json({ success: false, message: 'Failed to add court' });
  }
});

  app.get('/api/courts/owner-by-name', async (req, res) => {
  try {
    const { name } = req.query;
    if (!name) return res.status(400).json({ success: false, message: 'name query param required' });
    const result = await pool.query(
      `SELECT owner_email FROM pickle_courts WHERE LOWER(name) = LOWER($1) OR $1 ILIKE '%' || name || '%' OR name ILIKE '%' || $1 || '%' LIMIT 1`,
      [name]
    );
    if (result.rows.length === 0 || !result.rows[0].owner_email) {
      return res.json({ success: true, owner_email: 'rodge1109@yahoo.com' }); // fallback to default owner
    }
    res.json({ success: true, owner_email: result.rows[0].owner_email });
  } catch (error) {
    console.error('Error fetching court owner:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch court owner' });
  }
});

app.get('/api/courts/:email', async (req, res) => {
  try {
    const { email } = req.params;
    const result = await pool.query(
      'SELECT * FROM pickle_courts WHERE LOWER(TRIM(owner_email)) = LOWER(TRIM($1)) ORDER BY created_at DESC',
      [email]
    );
    const mappedCourts = result.rows.map(c => ({
      ...c,
      facilities: parseFacilitiesHelper(c.facilities)
    }));
    res.json({ success: true, courts: mappedCourts });
  } catch (error) {
    console.error('Error fetching courts:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch courts' });
  }
});

app.put('/api/courts/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { 
      name, duration, description, active, 
      basePrice, hourlyPrices, address, facilities, courtNumber,
      latitude, longitude, openTime, closeTime,
      venue_name, venueName, venue,
      logoUrl, images, photos,
      dayDiscountRate, isDayDiscountActive,
      nightDiscountRate, isNightDiscountActive,
      bookingPolicy, aboutVenue, faq,
      day_start_hour, dayStartHour, day_start, dayStart,
      night_start_hour, nightStartHour, night_start, nightStart
    } = req.body;

    const finalOpenTime = openTime || req.body.open_time || '00:00';
    const finalCloseTime = closeTime || req.body.close_time || '23:59';
    const finalCourtNumber = courtNumber || req.body.court_number || null;
    const finalVenueName = venue_name || venueName || venue || '';
    const finalImages = images || photos || [];
    const finalDayStart = day_start_hour !== undefined ? day_start_hour : (dayStartHour !== undefined ? dayStartHour : (day_start !== undefined ? day_start : (dayStart !== undefined ? dayStart : 6)));
    const finalNightStart = night_start_hour !== undefined ? night_start_hour : (nightStartHour !== undefined ? nightStartHour : (night_start !== undefined ? night_start : (nightStart !== undefined ? nightStart : 18)));

    const result = await pool.query(
      `UPDATE pickle_courts 
       SET name = $1, duration = $2, description = $3, active = $4, 
           base_price = $5, hourly_prices = $6, address = $7, facilities = $8, court_number = $9,
           latitude = $10, longitude = $11, open_time = $12, close_time = $13,
           venue_name = $14, logo_url = $15, images = $16, day_discount_rate = $17, is_day_discount_active = $18,
           night_discount_rate = $19, is_night_discount_active = $20, booking_policy = $21, about_venue = $22, faq = $23,
           day_start_hour = $24, night_start_hour = $25,
           updated_at = NOW() 
       WHERE id = $26 RETURNING *`,
      [
        name, duration || 30, description || '', active !== undefined ? active : true, 
        basePrice || 0, hourlyPrices ? JSON.stringify(hourlyPrices) : null, 
        address || '', (facilities !== undefined && facilities !== null) ? (typeof facilities === 'string' ? facilities : JSON.stringify(facilities)) : '[]', finalCourtNumber, latitude || null, longitude || null,
        finalOpenTime, finalCloseTime,
        finalVenueName, logoUrl || null, JSON.stringify(finalImages),
        dayDiscountRate || 0, isDayDiscountActive || false,
        nightDiscountRate || 0, isNightDiscountActive || false,
        bookingPolicy || '', aboutVenue || '', faq || '',
        parseInt(finalDayStart) || 6, parseInt(finalNightStart) || 18,
        id
      ]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Court not found' });
    }
    res.json({
      success: true,
      court: {
        ...result.rows[0],
        facilities: parseFacilitiesHelper(result.rows[0].facilities)
      }
    });
  } catch (error) {
    console.error('Error updating court:', error);
    if (error.code === '23505') {
      return res.status(400).json({ success: false, message: 'A court with this Name and Court Number already exists.' });
    }
    res.status(500).json({ success: false, message: 'Failed to update court' });
  }
});

app.delete('/api/courts/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query('DELETE FROM pickle_courts WHERE id = $1 RETURNING *', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Court not found' });
    }
    res.json({ success: true, message: 'Court deleted successfully' });
  } catch (error) {
    console.error('Error deleting court:', error);
    res.status(500).json({ success: false, message: 'Failed to delete court' });
  }
});

app.post('/api/courts/:id/toggle-active', async (req, res) => {
  try {
    const { id } = req.params;
    const isActive = req.body.active === true || req.body.isActive === true;
    const result = await pool.query(
      'UPDATE pickle_courts SET active = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
      [isActive, id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Court not found' });
    }
    res.json({ success: true, active: isActive, court: result.rows[0] });
  } catch (err) {
    console.error('Error toggling court active status:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/admin/courts/toggle-active', async (req, res) => {
  try {
    const { courtId, venueName, ownerEmail, isActive } = req.body;
    const activeBool = isActive === true;
    if (courtId) {
      await pool.query('UPDATE pickle_courts SET active = $1, updated_at = NOW() WHERE id = $2', [activeBool, courtId]);
    } else if (venueName && ownerEmail) {
      await pool.query(
        'UPDATE pickle_courts SET active = $1, updated_at = NOW() WHERE LOWER(TRIM(venue_name)) = LOWER(TRIM($2)) AND LOWER(TRIM(owner_email)) = LOWER(TRIM($3))',
        [activeBool, venueName, ownerEmail]
      );
    } else if (ownerEmail) {
      await pool.query(
        'UPDATE pickle_courts SET active = $1, updated_at = NOW() WHERE LOWER(TRIM(owner_email)) = LOWER(TRIM($2))',
        [activeBool, ownerEmail]
      );
    }
    res.json({ success: true, isActive: activeBool });
  } catch (err) {
    console.error('Error toggling admin court active status:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post('/api/courts/toggle-verified', async (req, res) => {
  try {
    const { courtId, venueName, ownerEmail, isVerified } = req.body;
    const verifyBool = isVerified === true;
    
    if (courtId) {
      await pool.query('UPDATE pickle_courts SET is_verified = $1, updated_at = NOW() WHERE id = $2', [verifyBool, courtId]);
    }
    if (venueName && ownerEmail) {
      await pool.query('UPDATE pickle_courts SET is_verified = $1, updated_at = NOW() WHERE LOWER(venue_name) = LOWER($2) AND LOWER(owner_email) = LOWER($3)', [verifyBool, venueName.trim(), ownerEmail.trim()]);
    } else if (venueName) {
      await pool.query('UPDATE pickle_courts SET is_verified = $1, updated_at = NOW() WHERE LOWER(venue_name) = LOWER($2)', [verifyBool, venueName.trim()]);
    }
    res.json({ success: true, isVerified: verifyBool });
  } catch (err) {
    console.error('Error toggling court verification:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// ==================== MESSAGING ====================

app.post('/api/messages', async (req, res) => {
  try {
    const { senderEmail, receiverEmail, courtName, message } = req.body;
    const result = await pool.query(
      `INSERT INTO pickle_messages (sender_email, receiver_email, court_name, message) 
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [senderEmail, receiverEmail, courtName, message]
    );
    res.status(201).json({ success: true, message: result.rows[0] });
  } catch (error) {
    console.error('Error sending message:', error);
    res.status(500).json({ success: false, message: 'Failed to send message' });
  }
});

app.get('/api/messages/inbox/:email', async (req, res) => {
  try {
    const { email } = req.params;
    
    // Get latest message for each unique conversation partner
    const query = `
      WITH RankedMessages AS (
        SELECT 
          m.*,
          CASE WHEN sender_email = $1 THEN receiver_email ELSE sender_email END as partner_email,
          ROW_NUMBER() OVER(
            PARTITION BY CASE WHEN sender_email = $1 THEN receiver_email ELSE sender_email END 
            ORDER BY created_at DESC
          ) as rn
        FROM pickle_messages m
        WHERE sender_email = $1 OR receiver_email = $1
      ),
      UnreadCounts AS (
        SELECT sender_email as partner_email, COUNT(*) as unread_count
        FROM pickle_messages
        WHERE receiver_email = $1 AND is_read = false
        GROUP BY sender_email
      )
      SELECT 
        rm.*, 
        u.full_name as partner_name,
        COALESCE(uc.unread_count, 0) as unread_count
      FROM RankedMessages rm
      LEFT JOIN users u ON rm.partner_email = u.email
      LEFT JOIN UnreadCounts uc ON rm.partner_email = uc.partner_email
      WHERE rm.rn = 1
      ORDER BY rm.created_at DESC
    `;
    const result = await pool.query(query, [email]);
    res.json({ success: true, inbox: result.rows });
  } catch (error) {
    console.error('Error fetching inbox:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch inbox' });
  }
});

app.get('/api/messages/chat/:email1/:email2', async (req, res) => {
  try {
    const { email1, email2 } = req.params;
    
    // Mark as read where email1 is the receiver and email2 is the sender
    await pool.query(
      'UPDATE pickle_messages SET is_read = true WHERE receiver_email = $1 AND sender_email = $2',
      [email1, email2]
    );
    
    const result = await pool.query(
      `SELECT * FROM pickle_messages 
       WHERE (sender_email = $1 AND receiver_email = $2) 
          OR (sender_email = $2 AND receiver_email = $1)
       ORDER BY created_at ASC`,
      [email1, email2]
    );
    res.json({ success: true, messages: result.rows });
  } catch (error) {
    console.error('Error fetching chat history:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch chat history' });
  }
});

app.get('/api/messages/unread/:email', async (req, res) => {
  try {
    const { email } = req.params;
    const result = await pool.query(
      'SELECT COUNT(*) as count FROM pickle_messages WHERE receiver_email = $1 AND is_read = false',
      [email]
    );
    res.json({ success: true, count: parseInt(result.rows[0].count) });
  } catch (error) {
    console.error('Error fetching unread count:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch unread count' });
  }
});

// ==================== NOTIFICATIONS ====================

app.get('/api/notifications/:email', async (req, res) => {
  try {
    const { email } = req.params;
    const { rows } = await pool.query(
      'SELECT * FROM pickle_notifications WHERE user_email = $1 ORDER BY created_at DESC',
      [email]
    );
    res.json({ success: true, notifications: rows });
  } catch (error) {
    console.error('Error fetching notifications:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch notifications' });
  }
});

app.post('/api/notifications', async (req, res) => {
  try {
    const { user_email, sender_email, title, message } = req.body;
    await pool.query(
      'INSERT INTO pickle_notifications (user_email, sender_email, title, message) VALUES ($1, $2, $3, $4)',
      [user_email, sender_email, title, message]
    );
    res.json({ success: true, message: 'Notification sent successfully' });
  } catch (error) {
    console.error('Error sending notification:', error);
    res.status(500).json({ success: false, message: 'Failed to send notification' });
  }
});

app.delete('/api/notifications/:email', async (req, res) => {
  try {
    const { email } = req.params;
    await pool.query('DELETE FROM pickle_notifications WHERE user_email = $1', [email]);
    res.json({ success: true, message: 'Notifications cleared successfully' });
  } catch (error) {
    console.error('Error clearing notifications:', error);
    res.status(500).json({ success: false, message: 'Failed to clear notifications' });
  }
});

app.put('/api/notifications/:id/read', async (req, res) => {
  try {
    const { id } = req.params;
    await pool.query('UPDATE pickle_notifications SET is_read = TRUE WHERE id = $1', [id]);
    res.json({ success: true });
  } catch (error) {
    console.error('Error marking notification read:', error);
    res.status(500).json({ success: false });
  }
});

// ==================== FRONTEND STATIC SERVING ====================

// GET /api/open-plays
app.get('/api/open-plays', async (req, res) => {
  try {
    const { email } = req.query;
    const query = `
      SELECT
        a.*,
        COALESCE(p.participants_count, 0)::int AS current_participants,
        (a.open_play_max_players - COALESCE(p.participants_count, 0))::int AS spots_left,
        u.full_name as host_name,
        CASE WHEN $1::text IS NOT NULL THEN
          EXISTS(SELECT 1 FROM pickle_open_play_participants pp WHERE pp.appointment_id = a.id AND pp.user_email = $1)
        ELSE false END as has_joined
      FROM pickle_appointment a
      LEFT JOIN (
        SELECT appointment_id, COALESCE(SUM(1 + COALESCE(guest_count, 0)), 0) as participants_count
        FROM pickle_open_play_participants
        WHERE status != 'rejected'
        GROUP BY appointment_id
      ) p ON a.id = p.appointment_id
      LEFT JOIN users u ON a.email = u.email
      WHERE a.is_open_play = true
        AND a.status != 'cancelled'
        AND a.preferred_date >= CURRENT_DATE - INTERVAL '1 day'
      ORDER BY a.preferred_date ASC, a.preferred_time ASC
    `;
    const result = await pool.query(query, [email || null]);
    res.json({ success: true, openPlays: result.rows });
  } catch (err) {
    console.error('Fetch open plays error:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// POST /api/open-plays/join
app.post('/api/open-plays/join', upload.single('proofOfPayment'), async (req, res) => {
  try {
    const { appointmentId, userEmail } = req.body;
    const proofOfPayment = req.body.proofOfPayment || (req.file ? req.file.path : null);
    const guestCount = parseInt(req.body.guestCount || 0, 10);
    
    const appointmentIds = req.body.appointmentId.split(',').map(id => id.trim());
    
    if (appointmentIds.length === 0 || !userEmail) {
      return res.status(400).json({ success: false, message: 'Missing required fields' });
    }

    // First check capacity for ALL requested slots
    for (const id of appointmentIds) {
      const checkQuery = `
        SELECT a.open_play_max_players, COALESCE(p.participants_count, 0) as current_participants
        FROM pickle_appointment a
        LEFT JOIN (
          SELECT appointment_id, COALESCE(SUM(1 + COALESCE(guest_count, 0)), 0) as participants_count
          FROM pickle_open_play_participants
          WHERE status != 'rejected'
          GROUP BY appointment_id
        ) p ON a.id = p.appointment_id
        WHERE a.id = $1
      `;
      const checkResult = await pool.query(checkQuery, [id]);
      if (checkResult.rows.length === 0) {
        return res.status(404).json({ success: false, message: `Open play not found for id ${id}` });
      }
      
      if (checkResult.rows[0].current_participants + (1 + guestCount) > checkResult.rows[0].open_play_max_players) {
        return res.status(400).json({ success: false, message: 'One or more of the selected time slots do not have enough spots left' });
      }
    }

    // If all checks pass, insert participants for all slots
    for (const id of appointmentIds) {
      try {
        await pool.query(
          `INSERT INTO pickle_open_play_participants (appointment_id, user_email, payment_proof, guest_count) VALUES ($1, $2, $3, $4)`,
          [id, userEmail, proofOfPayment, guestCount]
        );
      } catch (err) {
        if (err.code !== '23505') throw err; // ignore duplicate errors if they already joined one of them
      }
    }

    res.json({ success: true, message: 'Successfully joined open play' });
  } catch (err) {
    console.error('Join open play error:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// PATCH /api/open-plays/:id
app.patch('/api/open-plays/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      openPlayType,
      openPlayMaxPlayers,
      openPlayPrice,
      openPlayInstructions,
      openPlayPaymentDetails
    } = req.body;

    const query = `
      UPDATE pickle_appointment 
      SET 
        open_play_type = $1,
        open_play_max_players = $2,
        open_play_price = $3,
        open_play_instructions = $4,
        open_play_payment_details = $5
      WHERE id = $6 AND is_open_play = true
      RETURNING *
    `;

    const values = [
      openPlayType || 'DOUBLES',
      openPlayMaxPlayers ? parseInt(openPlayMaxPlayers) : 4,
      openPlayPrice ? parseFloat(openPlayPrice) : 0.00,
      openPlayInstructions || null,
      openPlayPaymentDetails || null,
      id
    ];

    const result = await pool.query(query, values);

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Open play not found' });
    }

    res.json({ success: true, openPlay: result.rows[0] });
  } catch (err) {
    console.error('Update open play error:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// GET /api/open-plays/hosted/:email
app.get('/api/open-plays/hosted/:email', async (req, res) => {
  try {
    const { email } = req.params;
    const query = `
      SELECT a.*, 
        COALESCE(p.participants_count, 0) as current_participants,
        u.full_name as host_name,
        a.challenge_description
      FROM pickle_appointment a
      LEFT JOIN users u ON a.email = u.email
      LEFT JOIN (
        SELECT appointment_id, COALESCE(SUM(1 + COALESCE(guest_count, 0)), 0) as participants_count
        FROM pickle_open_play_participants
        WHERE status != 'rejected'
        GROUP BY appointment_id
      ) p ON a.id = p.appointment_id
      WHERE a.is_open_play = true AND a.email = $1
      ORDER BY a.preferred_date DESC, a.preferred_time DESC
    `;
    const result = await pool.query(query, [email]);
    res.json({ success: true, openPlays: result.rows });
  } catch (err) {
    console.error('Fetch hosted open plays error:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// GET /api/open-plays/:id/participants
app.get('/api/open-plays/:id/participants', async (req, res) => {
  try {
    const { id } = req.params;
    const query = `
      SELECT DISTINCT ON (p.user_email) p.id, p.user_email, p.payment_proof, p.joined_at, u.full_name, p.status, p.guest_count
      FROM pickle_open_play_participants p
      LEFT JOIN users u ON p.user_email = u.email
      WHERE p.appointment_id = ANY(string_to_array($1, ',')::int[])
      ORDER BY p.user_email, p.joined_at DESC
    `;
    const result = await pool.query(query, [id]);
    res.json({ success: true, participants: result.rows });
  } catch (err) {
    console.error('Fetch open play participants error:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// PUT /api/open-plays/participants/status
app.put('/api/open-plays/participants/status', async (req, res) => {
  const { userEmail, appointmentIds, status } = req.body;
  try {
    await pool.query(
      `UPDATE pickle_open_play_participants 
       SET status = $1 
       WHERE user_email = $2 AND appointment_id = ANY(string_to_array($3, ',')::int[])`,
      [status, userEmail, appointmentIds]
    );

    if (status === 'approved') {
      const firstId = appointmentIds.split(',')[0].trim();
      const playQuery = `
        SELECT service_type, 
               to_char(preferred_date, 'Mon DD, YYYY') as f_date, 
               preferred_time 
        FROM pickle_appointment 
        WHERE id = $1
      `;
      const playRes = await pool.query(playQuery, [firstId]);
      
      let chatMsg = 'Your request to join the Open Play has been approved!';
      let notifMsg = 'You have been approved to join the Open Play session.';
      
      if (playRes.rows.length > 0) {
        const p = playRes.rows[0];
        chatMsg = `Your request to join the Open Play (${p.service_type}) on ${p.f_date} at ${p.preferred_time} has been approved!`;
        notifMsg = `You have been approved to join the Open Play on ${p.f_date} at ${p.preferred_time}.`;
      }

      // Notify the user via chat message and push notification
      const msgQuery = `
        INSERT INTO pickle_messages (sender_email, receiver_email, court_name, message)
        VALUES ('System', $1, 'Open Play', $2)
      `;
      await pool.query(msgQuery, [userEmail, chatMsg]);

      const notifQuery = `
        INSERT INTO pickle_notifications (user_email, sender_email, title, message)
        VALUES ($1, 'System', 'Open Play Approved', $2)
      `;
      await pool.query(notifQuery, [userEmail, notifMsg]);
    }
    
    // Optional: Notify on rejection based on future requirements

    res.json({ success: true, message: 'Status updated successfully' });
  } catch (err) {
    console.error('Update participant status error:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// ==================== OPEN CHALLENGES ====================

// GET /api/open-challenges
app.get('/api/open-challenges', async (req, res) => {
  try {
    let query = `
      SELECT a.id, a.full_name as host_name, a.service_type, 
             to_char(a.preferred_date, 'YYYY-MM-DD') as preferred_date, 
             a.preferred_time, a.is_open_challenge, a.challenge_type, a.host_tandem_name, a.challenge_description,
             a.email as host_email,
             req.challenger_name as accepted_challenger_name
      FROM pickle_appointment a
      LEFT JOIN pickle_challenge_requests req ON a.id = req.appointment_id AND req.status = 'accepted'
      WHERE a.is_open_challenge = true 
        AND a.preferred_date >= CURRENT_DATE 
        AND a.status IN ('confirmed', 'queued')
      ORDER BY a.preferred_date ASC, a.preferred_time ASC
    `;

    const result = await pool.query(query);
    res.json({ success: true, challenges: result.rows });
  } catch (err) {
    console.error('Error fetching open challenges:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// POST /api/challenges/apply
app.post('/api/challenges/apply', async (req, res) => {
  try {
    const { appointmentId, challengerEmail, challengerName } = req.body;
    
    // Check if already applied
    const checkQuery = `SELECT id FROM pickle_challenge_requests WHERE appointment_id = $1 AND challenger_email = $2`;
    const checkRes = await pool.query(checkQuery, [appointmentId, challengerEmail]);
    if (checkRes.rows.length > 0) {
      return res.status(400).json({ success: false, message: 'You have already applied to this challenge.' });
    }

    const insertQuery = `
      INSERT INTO pickle_challenge_requests (appointment_id, challenger_email, challenger_name, status)
      VALUES ($1, $2, $3, 'pending')
      RETURNING *
    `;
    const result = await pool.query(insertQuery, [appointmentId, challengerEmail, challengerName]);
    res.json({ success: true, request: result.rows[0] });
  } catch (err) {
    console.error('Error applying to challenge:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// GET /api/challenges/:id/requests
app.get('/api/challenges/:id/requests', async (req, res) => {
  try {
    const { id } = req.params;
    const query = `
      SELECT * FROM pickle_challenge_requests 
      WHERE appointment_id = $1 
      ORDER BY created_at ASC
    `;
    const result = await pool.query(query, [id]);
    res.json({ success: true, requests: result.rows });
  } catch (err) {
    console.error('Error fetching challenge requests:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// GET /api/agora/token
app.get('/api/agora/token', (req, res) => {
  const { channelName } = req.query;
  if (!channelName) {
    return res.status(400).json({ success: false, message: 'channelName is required' });
  }

  const appId = 'b1f93855c6294b249f37356fff875a2d';
  const appCertificate = '60d16d8c1c284f3bbebc4c21d72b3b4e';
  const uid = 0; // Using 0 means we allow Agora to auto-assign a UID
  const role = RtcRole.PUBLISHER; // Publisher role covers both sending and receiving
  const expirationTimeInSeconds = 3600 * 4; // 4 hours
  const currentTimestamp = Math.floor(Date.now() / 1000);
  const privilegeExpiredTs = currentTimestamp + expirationTimeInSeconds;

  try {
    const token = RtcTokenBuilder.buildTokenWithUid(
      appId,
      appCertificate,
      channelName,
      uid,
      role,
      privilegeExpiredTs
    );
    res.json({ success: true, token });
  } catch (err) {
    console.error('Error generating Agora token:', err);
    res.status(500).json({ success: false, message: 'Failed to generate token' });
  }
});

// POST /api/challenges/accept
app.post('/api/challenges/accept', async (req, res) => {
  try {
    const { requestId, appointmentId } = req.body;
    
    await pool.query('BEGIN');
    
    // Accept this request
    await pool.query(`UPDATE pickle_challenge_requests SET status = 'accepted' WHERE id = $1`, [requestId]);
    
    // Reject all others for this appointment
    await pool.query(`UPDATE pickle_challenge_requests SET status = 'rejected' WHERE appointment_id = $1 AND id != $2`, [appointmentId, requestId]);
    
    // Add the challenger to participants so it appears in their Next Booking
    const reqInfo = await pool.query(`SELECT challenger_email, challenger_name FROM pickle_challenge_requests WHERE id = $1`, [requestId]);
    if (reqInfo.rows.length > 0) {
      const c = reqInfo.rows[0];
      await pool.query(
        `INSERT INTO pickle_open_play_participants (appointment_id, user_email, status) VALUES ($1, $2, 'approved')`,
        [appointmentId, c.challenger_email]
      );
    }
    
    await pool.query('COMMIT');
    res.json({ success: true, message: 'Challenger accepted successfully' });
  } catch (err) {
    await pool.query('ROLLBACK');
    console.error('Error accepting challenger:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// POST /api/challenges/redo
app.post('/api/challenges/redo', async (req, res) => {
  try {
    const { appointmentId } = req.body;
    
    await pool.query('BEGIN');
    
    // Remove the currently accepted challenger from participants
    await pool.query(
      `DELETE FROM pickle_open_play_participants WHERE appointment_id = $1`, 
      [appointmentId]
    );
    
    // Reset all requests for this appointment to pending
    await pool.query(
      `UPDATE pickle_challenge_requests SET status = 'pending' WHERE appointment_id = $1`, 
      [appointmentId]
    );
    
    await pool.query('COMMIT');
    res.json({ success: true, message: 'Challenge successfully reset.' });
  } catch (err) {
    await pool.query('ROLLBACK');
    console.error('Error redoing challenge:', err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// Serve React static files in production
const frontendDistPath = path.join(__dirname, '../dist');
app.use(express.static(frontendDistPath));

// Get owner earnings
app.get('/api/owner-earnings/:email', async (req, res) => {
  try {
    const ownerEmail = req.params.email;
    
    // Fetch all bookings for courts owned by this owner (including offline blocks)
    const { startDate, endDate } = req.query;
    let query = `
      SELECT a.id, a.full_name as player_name, CASE WHEN a.proof_of_payment IS NOT NULL AND LENGTH(a.proof_of_payment) > 1000 THEN CASE WHEN a.proof_of_payment LIKE 'REF:%|%' THEN TRIM(SPLIT_PART(a.proof_of_payment, '|', 1)) ELSE NULL END ELSE a.proof_of_payment END as proof_of_payment, a.agent_code,
        a.preferred_date, 
        a.preferred_time, 
        a.total_amount, 
        a.status,
        a.payment_method,
        a.is_open_play,
        a.created_at,
        c.name as court_name,
        COALESCE(c.venue_name, c.name) as venue_name,
        c.owner_email as owner_email
      FROM pickle_appointment a
      JOIN pickle_courts c ON (LOWER(TRIM(a.service_type)) = LOWER(TRIM(c.name)) OR a.specialist_id = c.id)
      WHERE LOWER(TRIM(c.owner_email)) = LOWER(TRIM($1)) 
        AND a.status != 'cancelled'
        AND a.status != 'held'
        AND LOWER(TRIM(COALESCE(a.full_name, ''))) != 'temporary hold'
    `;
    
    const params = [ownerEmail];
    
    if (startDate && endDate) {
      query += ` AND DATE(a.created_at) >= $2 AND DATE(a.created_at) <= $3`;
      params.push(startDate, endDate);
    }
    
    query += ` ORDER BY a.created_at DESC`;
    
    const { rows } = await pool.query(query, params);
    
    // Calculate totals: P15 fixed service charge per booking session; offline bookings have 0 gross and 0 net
    let grossEarnings = 0;
    let totalServiceFee = 0;
    let totalNetEarnings = 0;
    
    const transactions = rows.map(row => {
      const bType = (row.booking_type || '').toLowerCase();
      const status = (row.status || '').toLowerCase();
      const pName = (row.player_name || '').toLowerCase();
      const pMethod = (row.payment_method || '').toLowerCase();

      const isOfflineBlock = status === 'blocked' ||
        status.includes('block') ||
        status.includes('maintenance') ||
        bType === 'owner_block' ||
        bType.includes('offline') ||
        bType.includes('block') ||
        bType.includes('maintenance') ||
        bType.includes('walk') ||
        pName.includes('offline') ||
        pName.includes('maintenance') ||
        pName.includes('block') ||
        pMethod === 'cash' ||
        pMethod === 'offline';

      const totalAmount = parseFloat(row.total_amount) || 0;
      const serviceFee = 15.0; // P15 service charge per booking session
      const gross = isOfflineBlock ? 0.0 : totalAmount;
      const netEarnings = isOfflineBlock ? 0.0 : (totalAmount > serviceFee ? totalAmount - serviceFee : totalAmount);

      grossEarnings += gross;
      totalServiceFee += serviceFee;
      totalNetEarnings += netEarnings;
      
      return {
        ...row,
        amount: isOfflineBlock ? 0.0 : totalAmount,
        gross: gross,
        gross_amount: gross,
        grossAmount: gross,
        serviceFee: serviceFee,
        service_fee: serviceFee,
        netEarnings: netEarnings,
        net_amount: netEarnings,
        court_net: netEarnings,
        is_offline: isOfflineBlock
      };
    });
    
    res.json({
      success: true,
      grossEarnings,
      totalServiceFee,
      totalNetEarnings,
      transactions
    });
  } catch (error) {
    console.error('Error fetching owner earnings:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});
// ==================== COURT OWNER LEDGER ====================
// Get summary of all owners and their current ledger balances
app.get('/api/ledger/owners', async (req, res) => {
  try {
    const query = `
      WITH ledger_totals AS (
        SELECT 
          LOWER(TRIM(owner_email)) as owner_email_key,
          COALESCE(SUM(CASE WHEN LOWER(type) = 'charge' THEN amount ELSE 0 END), 0) as total_charges,
          COALESCE(SUM(CASE WHEN LOWER(type) = 'payment' THEN amount ELSE 0 END), 0) as total_payments,
          COUNT(*) as total_entries,
          MAX(transaction_date) as last_transaction_date
        FROM court_owner_ledger
        GROUP BY LOWER(TRIM(owner_email))
      ),
      courts_owners AS (
        SELECT 
          LOWER(TRIM(c.owner_email)) as owner_email_key,
          TRIM(c.owner_email) as owner_email,
          MAX(COALESCE(c.venue_name, c.name, '')) as venue_name,
          MAX(COALESCE(u.full_name, '')) as owner_name
        FROM pickle_courts c
        LEFT JOIN users u ON LOWER(TRIM(c.owner_email)) = LOWER(TRIM(u.email))
        WHERE c.owner_email IS NOT NULL AND TRIM(c.owner_email) != ''
        GROUP BY LOWER(TRIM(c.owner_email)), TRIM(c.owner_email)
      )
      SELECT 
        COALESCE(co.owner_email, lt.owner_email_key) as owner_email,
        COALESCE(NULLIF(co.owner_name, ''), 'Court Owner') as owner_name,
        COALESCE(co.venue_name, 'Pickleball Court') as venue_name,
        COALESCE(lt.total_charges, 0)::numeric(12,2) as total_charges,
        COALESCE(lt.total_payments, 0)::numeric(12,2) as total_payments,
        (COALESCE(lt.total_charges, 0) - COALESCE(lt.total_payments, 0))::numeric(12,2) as current_balance,
        COALESCE(lt.total_entries, 0)::int as total_entries,
        lt.last_transaction_date
      FROM courts_owners co
      FULL OUTER JOIN ledger_totals lt ON co.owner_email_key = lt.owner_email_key
      ORDER BY venue_name ASC, owner_email ASC;
    `;
    const { rows } = await pool.query(query);
    res.json({ success: true, owners: rows });
  } catch (error) {
    console.error('Error fetching ledger owners:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// Get ledger transactions for a specific court owner
app.get('/api/ledger/:ownerEmail', async (req, res) => {
  try {
    const ownerEmail = req.params.ownerEmail;
    if (!ownerEmail) {
      return res.status(400).json({ success: false, message: 'Owner email is required' });
    }

    const { startDate, endDate, search } = req.query;
    let query = `
      SELECT 
        id,
        owner_email,
        venue_name,
        TO_CHAR(transaction_date, 'YYYY-MM-DD') as transaction_date,
        particulars,
        type,
        amount::numeric(12,2) as amount,
        reference_number,
        notes,
        created_by,
        created_at,
        updated_at
      FROM court_owner_ledger
      WHERE LOWER(TRIM(owner_email)) = LOWER(TRIM($1))
    `;
    const params = [ownerEmail];

    if (startDate && endDate) {
      params.push(startDate, endDate);
      query += ' AND transaction_date >= $' + (params.length - 1) + ' AND transaction_date <= $' + params.length;
    }

    if (search && search.trim() !== '') {
      params.push('%' + search.trim().toLowerCase() + '%');
      query += ' AND (LOWER(particulars) LIKE $' + params.length + ' OR LOWER(COALESCE(reference_number, \'\')) LIKE $' + params.length + ')';
    }

    query += ' ORDER BY transaction_date ASC, id ASC';

    const { rows } = await pool.query(query, params);

    // Compute running balance chronologically
    let runningBalance = 0.0;
    let totalCharges = 0.0;
    let totalPayments = 0.0;

    const entries = rows.map(row => {
      const amt = parseFloat(row.amount) || 0.0;
      const isCharge = (row.type || '').toLowerCase() === 'charge';
      const charges = isCharge ? amt : 0.0;
      const payment = !isCharge ? amt : 0.0;

      totalCharges += charges;
      totalPayments += payment;
      runningBalance += (charges - payment);

      return {
        ...row,
        charges: parseFloat(charges.toFixed(2)),
        payment: parseFloat(payment.toFixed(2)),
        running_balance: parseFloat(runningBalance.toFixed(2))
      };
    });

    res.json({
      success: true,
      owner_email: ownerEmail,
      total_charges: parseFloat(totalCharges.toFixed(2)),
      total_payments: parseFloat(totalPayments.toFixed(2)),
      current_balance: parseFloat(runningBalance.toFixed(2)),
      entries
    });
  } catch (error) {
    console.error('Error fetching owner ledger:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// Create manual ledger transaction (Super Admin)
app.post('/api/ledger', async (req, res) => {
  try {
    const {
      owner_email,
      venue_name,
      transaction_date,
      particulars,
      type,
      amount,
      reference_number,
      notes,
      created_by
    } = req.body;

    if (!owner_email || !particulars || !type || amount === undefined || amount === null) {
      return res.status(400).json({
        success: false,
        message: 'owner_email, particulars, type, and amount are required'
      });
    }

    const cleanType = type.toLowerCase() === 'payment' ? 'payment' : 'charge';
    const parsedAmount = Math.abs(parseFloat(amount) || 0.0);
    const dateVal = transaction_date || new Date().toISOString().split('T')[0];

    const insertQuery = `
      INSERT INTO court_owner_ledger (
        owner_email,
        venue_name,
        transaction_date,
        particulars,
        type,
        amount,
        reference_number,
        notes,
        created_by
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING 
        id,
        owner_email,
        venue_name,
        TO_CHAR(transaction_date, 'YYYY-MM-DD') as transaction_date,
        particulars,
        type,
        amount::numeric(12,2) as amount,
        reference_number,
        notes,
        created_by,
        created_at,
        updated_at;
    `;

    const { rows } = await pool.query(insertQuery, [
      owner_email.trim(),
      venue_name || null,
      dateVal,
      particulars.trim(),
      cleanType,
      parsedAmount,
      reference_number || null,
      notes || null,
      created_by || 'Super Admin'
    ]);

    res.status(201).json({
      success: true,
      message: 'Ledger transaction added successfully',
      entry: rows[0]
    });
  } catch (error) {
    console.error('Error creating ledger entry:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// Update ledger transaction (Super Admin)
app.put('/api/ledger/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id) {
      return res.status(400).json({ success: false, message: 'Valid entry ID required' });
    }

    const {
      owner_email,
      venue_name,
      transaction_date,
      particulars,
      type,
      amount,
      reference_number,
      notes
    } = req.body;

    const cleanType = type && type.toLowerCase() === 'payment' ? 'payment' : 'charge';
    const parsedAmount = Math.abs(parseFloat(amount) || 0.0);

    const updateQuery = `
      UPDATE court_owner_ledger
      SET 
        owner_email = COALESCE(NULLIF($1, ''), owner_email),
        venue_name = COALESCE($2, venue_name),
        transaction_date = COALESCE($3, transaction_date),
        particulars = COALESCE(NULLIF($4, ''), particulars),
        type = $5,
        amount = $6,
        reference_number = $7,
        notes = $8,
        updated_at = NOW()
      WHERE id = $9
      RETURNING 
        id,
        owner_email,
        venue_name,
        TO_CHAR(transaction_date, 'YYYY-MM-DD') as transaction_date,
        particulars,
        type,
        amount::numeric(12,2) as amount,
        reference_number,
        notes,
        created_by,
        created_at,
        updated_at;
    `;

    const { rows } = await pool.query(updateQuery, [
      owner_email ? owner_email.trim() : '',
      venue_name || null,
      transaction_date || null,
      particulars ? particulars.trim() : '',
      cleanType,
      parsedAmount,
      reference_number || null,
      notes || null,
      id
    ]);

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Ledger entry not found' });
    }

    res.json({
      success: true,
      message: 'Ledger transaction updated successfully',
      entry: rows[0]
    });
  } catch (error) {
    console.error('Error updating ledger entry:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// Delete ledger transaction (Super Admin)
app.delete('/api/ledger/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    if (!id) {
      return res.status(400).json({ success: false, message: 'Valid entry ID required' });
    }

    const { rowCount } = await pool.query('DELETE FROM court_owner_ledger WHERE id = $1', [id]);
    if (rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Ledger entry not found' });
    }

    res.json({
      success: true,
      message: 'Ledger entry deleted successfully'
    });
  } catch (error) {
    console.error('Error deleting ledger entry:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// ==================== FORGOT PASSWORD ====================
app.post('/api/user/forgot-password', async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ success: false, message: 'Email required' });

  try {
    const userResult = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
    if (userResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = new Date(Date.now() + 15 * 60000); // 15 mins

    await pool.query(
      'INSERT INTO password_resets (email, otp, expires_at) VALUES ($1, $2, $3)',
      [email, otp, expiresAt]
    );

    const mailOptions = {
      from: `"${getSetting('clinic_name', 'System')}" <${process.env.EMAIL_USER}>`,
      to: email,
      subject: 'Password Reset OTP',
      text: `Your password reset OTP is: ${otp}\nIt will expire in 15 minutes.`
    };
    await transporter.sendMail(mailOptions);

    res.json({ success: true, message: 'OTP sent to email' });
  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({ success: false, message: 'Failed to process request' });
  }
});

app.post('/api/user/reset-password', async (req, res) => {
  const { email, otp, newPassword } = req.body;
  if (!email || !otp || !newPassword) return res.status(400).json({ success: false, message: 'All fields required' });

  try {
    const resetResult = await pool.query(
      'SELECT * FROM password_resets WHERE email = $1 AND otp = $2 ORDER BY created_at DESC LIMIT 1',
      [email, otp]
    );

    if (resetResult.rows.length === 0) {
      return res.status(400).json({ success: false, message: 'Invalid OTP' });
    }

    const resetRecord = resetResult.rows[0];
    if (new Date(resetRecord.expires_at) < new Date()) {
      return res.status(400).json({ success: false, message: 'OTP expired' });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await pool.query('UPDATE users SET password = $1 WHERE email = $2', [hashedPassword, email]);
    await pool.query('DELETE FROM password_resets WHERE email = $1', [email]);

    res.json({ success: true, message: 'Password reset successful' });
  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({ success: false, message: 'Failed to reset password' });
  }
});

// ==================== PASALO ENDPOINTS ====================

app.post('/api/appointments/:id/pasalo', async (req, res) => {
  try {
    const { id } = req.params;
    const { assumePrice, assumeNotes } = req.body;
    await pool.query(
      'UPDATE pickle_appointment SET is_assume = true, assume_price = $1, assume_notes = $2 WHERE id = $3',
      [assumePrice, assumeNotes, id]
    );
    res.json({ success: true, message: 'Posted for Pasalo successfully' });
  } catch (error) {
    console.error('Error posting pasalo:', error);
    res.status(500).json({ success: false, message: 'Failed to post pasalo' });
  }
});

app.get('/api/pasalo-courts', async (req, res) => {
  try {
    const query = `
      SELECT a.id, a.full_name as current_owner_name, a.email as current_owner_email,
             a.preferred_date, a.preferred_time, a.status, a.service_type as court_name,
             a.assume_price, a.assume_notes,
             u.gcash_number, u.paymaya_number, u.bank_account, u.bank_account_name,
             c.address as court_address
      FROM pickle_appointment a
      LEFT JOIN users u ON a.email = u.email
      LEFT JOIN pickle_courts c ON a.service_type = c.name
      WHERE a.is_assume = true 
        AND a.status NOT IN ('cancelled', 'completed', 'declined')
        AND NOT EXISTS (
          SELECT 1 FROM pickle_pasalo_requests r 
          WHERE r.appointment_id = a.id AND r.status IN ('accepted', 'payment_sent')
        )
      ORDER BY a.preferred_date ASC
    `;
    const result = await pool.query(query);
    res.json({ success: true, pasaloCourts: result.rows });
  } catch (error) {
    console.error('Error fetching pasalo courts:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch pasalo courts' });
  }
});

app.post('/api/appointments/:id/accept-pasalo', async (req, res) => {
  try {
    const { id } = req.params;
    const { requesterEmail, requesterName, requesterPhone, proofOfPayment } = req.body;
    
    // Safety check: ensure court is still available for pasalo
    const checkResult = await pool.query('SELECT is_assume FROM pickle_appointment WHERE id = $1', [id]);
    if (checkResult.rows.length === 0 || checkResult.rows[0].is_assume !== true) {
      return res.status(400).json({ success: false, message: 'Sorry, this court has already been transferred or is no longer available.' });
    }

    // Safety check: ensure there is no accepted/payment_sent request already
    const checkReq = await pool.query("SELECT 1 FROM pickle_pasalo_requests WHERE appointment_id = $1 AND status IN ('accepted', 'payment_sent')", [id]);
    if (checkReq.rows.length > 0) {
      return res.status(400).json({ success: false, message: 'Sorry, this court is currently pending payment by another player.' });
    }

    await pool.query(
      `INSERT INTO pickle_pasalo_requests 
       (appointment_id, requester_email, requester_name, requester_phone, proof_of_payment, status) 
       VALUES ($1, $2, $3, $4, $5, 'pending')`,
      [id, requesterEmail, requesterName, requesterPhone, proofOfPayment || null]
    );
    res.json({ success: true, message: 'Pasalo request sent successfully' });
  } catch (error) {
    console.error('Error accepting pasalo:', error);
    res.status(500).json({ success: false, message: 'Failed to send pasalo request' });
  }
});

app.get('/api/appointments/:id/pasalo-requests', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      'SELECT * FROM pickle_pasalo_requests WHERE appointment_id = $1 ORDER BY created_at ASC',
      [id]
    );
    res.json({ success: true, requests: result.rows });
  } catch (error) {
    console.error('Error fetching pasalo requests:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch pasalo requests' });
  }
});

// Fetch outgoing pasalo requests for a user
app.get('/api/user/pasalo-requests/:email', async (req, res) => {
  try {
    const { email } = req.params;
    const query = `
      SELECT r.*, a.service_type as court_name, a.preferred_date, a.preferred_time, a.assume_price,
             u.full_name as owner_name, u.gcash_number, u.paymaya_number, u.bank_account, u.bank_account_name
      FROM pickle_pasalo_requests r
      JOIN pickle_appointment a ON r.appointment_id = a.id
      JOIN users u ON a.email = u.email
      WHERE r.requester_email = $1
      ORDER BY r.created_at DESC
    `;
    const result = await pool.query(query, [email]);
    res.json({ success: true, requests: result.rows });
  } catch (error) {
    console.error('Error fetching outgoing pasalo requests:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

app.post('/api/pasalo-requests/:id/accept', async (req, res) => {
  try {
    const { id } = req.params;
    await pool.query('UPDATE pickle_pasalo_requests SET status = $1 WHERE id = $2', ['accepted', id]);
    res.json({ success: true, message: 'Request accepted, waiting for payment' });
  } catch (error) {
    console.error('Error accepting pasalo request:', error);
    res.status(500).json({ success: false, message: 'Failed to accept request' });
  }
});

app.post('/api/pasalo-requests/:id/cancel-acceptance', async (req, res) => {
  try {
    const { id } = req.params;
    await pool.query('UPDATE pickle_pasalo_requests SET status = $1 WHERE id = $2', ['cancelled', id]);
    res.json({ success: true, message: 'Acceptance cancelled' });
  } catch (error) {
    console.error('Error cancelling pasalo request:', error);
    res.status(500).json({ success: false, message: 'Failed to cancel request' });
  }
});

app.post('/api/pasalo-requests/:id/upload-payment', async (req, res) => {
  try {
    const { id } = req.params;
    const { proofOfPayment } = req.body;
    await pool.query('UPDATE pickle_pasalo_requests SET status = $1, proof_of_payment = $2 WHERE id = $3', ['payment_sent', proofOfPayment, id]);
    res.json({ success: true, message: 'Payment uploaded successfully' });
  } catch (error) {
    console.error('Error uploading payment for pasalo:', error);
    res.status(500).json({ success: false, message: 'Failed to upload payment' });
  }
});

app.post('/api/pasalo-requests/:id/approve', async (req, res) => {
  try {
    const { id } = req.params;
    
    // Get the request
    const reqResult = await pool.query('SELECT * FROM pickle_pasalo_requests WHERE id = $1', [id]);
    if (reqResult.rows.length === 0) return res.status(404).json({ success: false, message: 'Request not found' });
    
    const request = reqResult.rows[0];
    const appointmentId = request.appointment_id;

    await pool.query('BEGIN');
    
    // Update request status
    await pool.query('UPDATE pickle_pasalo_requests SET status = $1 WHERE id = $2', ['completed', id]);
    // Reject other pending requests for this appointment
    await pool.query('UPDATE pickle_pasalo_requests SET status = $1 WHERE appointment_id = $2 AND id != $3', ['rejected', appointmentId, id]);
    
    // Transfer ownership of appointment
    await pool.query(
      `UPDATE pickle_appointment 
       SET email = $1, full_name = $2, phone_number = $3, is_assume = false, proof_of_payment = $4
       WHERE id = $5`,
      [request.requester_email, request.requester_name, request.requester_phone, request.proof_of_payment, appointmentId]
    );

    await pool.query('COMMIT');
    res.json({ success: true, message: 'Pasalo request approved and transferred' });
  } catch (error) {
    await pool.query('ROLLBACK');
    console.error('Error approving pasalo request:', error);
    res.status(500).json({ success: false, message: 'Failed to approve request' });
  }
});


// --- MEMBER LOYALTY & CUSTOMER MANAGEMENT ENDPOINTS ---

app.get('/api/owner/customers', async (req, res) => {
  try {
    const ownerEmail = req.query.owner_email;
    if (!ownerEmail) {
      return res.status(400).json({ success: false, message: 'owner_email is required' });
    }
    const result = await pool.query(
      'SELECT * FROM pickle_customer WHERE LOWER(owner_email) = LOWER($1) ORDER BY created_at DESC',
      [ownerEmail]
    );
    res.json({ success: true, customers: result.rows });
  } catch (error) {
    console.error('Error fetching owner customers:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

app.post('/api/owner/customers', async (req, res) => {
  try {
    const { owner_email, full_name, email, phone, is_member } = req.body;
    if (!owner_email || !full_name || !email) {
      return res.status(400).json({ success: false, message: 'owner_email, full_name, and email are required' });
    }
    const result = await pool.query(
      `INSERT INTO pickle_customer (owner_email, full_name, email, phone, is_member, updated_at)
       VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)
       ON CONFLICT (owner_email, email) DO UPDATE
       SET full_name = EXCLUDED.full_name,
           phone = EXCLUDED.phone,
           is_member = EXCLUDED.is_member,
           updated_at = CURRENT_TIMESTAMP
       RETURNING *`,
      [owner_email.trim(), full_name.trim(), email.trim().toLowerCase(), phone ? phone.trim() : null, is_member === true || is_member === 'true']
    );
    res.json({ success: true, customer: result.rows[0] });
  } catch (error) {
    console.error('Error saving owner customer:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

app.delete('/api/owner/customers/:id', async (req, res) => {
  try {
    const customerId = req.params.id;
    await pool.query('DELETE FROM pickle_customer WHERE id = $1', [customerId]);
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting customer:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

app.get('/api/owner/loyalty-settings', async (req, res) => {
  try {
    const ownerEmail = req.query.owner_email;
    if (!ownerEmail) {
      return res.status(400).json({ success: false, message: 'owner_email is required' });
    }
    const result = await pool.query(
      'SELECT * FROM pickle_loyalty_settings WHERE LOWER(owner_email) = LOWER($1)',
      [ownerEmail]
    );
    if (result.rows.length > 0) {
      res.json({ success: true, settings: result.rows[0] });
    } else {
      res.json({
        success: true,
        settings: {
          owner_email: ownerEmail,
          member_discount_type: 'PERCENTAGE',
          member_discount_value: 15.0,
          milestone_target: 10,
          free_reward_enabled: true
        }
      });
    }
  } catch (error) {
    console.error('Error fetching loyalty settings:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

app.post('/api/owner/loyalty-settings', async (req, res) => {
  try {
    const { owner_email, member_discount_type, member_discount_value, milestone_target, free_reward_enabled } = req.body;
    if (!owner_email) {
      return res.status(400).json({ success: false, message: 'owner_email is required' });
    }
    const result = await pool.query(
      `INSERT INTO pickle_loyalty_settings (owner_email, member_discount_type, member_discount_value, milestone_target, free_reward_enabled, updated_at)
       VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP)
       ON CONFLICT (owner_email) DO UPDATE
       SET member_discount_type = EXCLUDED.member_discount_type,
           member_discount_value = EXCLUDED.member_discount_value,
           milestone_target = EXCLUDED.milestone_target,
           free_reward_enabled = EXCLUDED.free_reward_enabled,
           updated_at = CURRENT_TIMESTAMP
       RETURNING *`,
      [owner_email.trim(), member_discount_type || 'PERCENTAGE', (member_discount_value !== undefined && member_discount_value !== null) ? member_discount_value : 0.0, milestone_target || 10, free_reward_enabled !== false]
    );
    res.json({ success: true, settings: result.rows[0] });
  } catch (error) {
    console.error('Error saving loyalty settings:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});


app.get('/api/customer/all-loyalty', async (req, res) => {
  try {
    const { email } = req.query;
    if (!email) {
      return res.status(400).json({ success: false, message: 'email is required' });
    }
    const result = await pool.query(
      'SELECT * FROM pickle_customer WHERE LOWER(email) = LOWER($1) ORDER BY stamp_count DESC, updated_at DESC',
      [email.trim()]
    );
    res.json({ success: true, loyalty_records: result.rows });
  } catch (error) {
    console.error('Error fetching all customer loyalty:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

app.get('/api/customer/loyalty-status', async (req, res) => {
  try {
    const { email, owner_email } = req.query;
    if (!email || !owner_email) {
      return res.status(400).json({ success: false, message: 'email and owner_email are required' });
    }
    const result = await pool.query(
      'SELECT * FROM pickle_customer WHERE LOWER(email) = LOWER($1) AND LOWER(owner_email) = LOWER($2)',
      [email.trim(), owner_email.trim()]
    );
    if (result.rows.length > 0) {
      res.json({ success: true, customer: result.rows[0] });
    } else {
      res.json({ success: true, customer: null });
    }
  } catch (error) {
    console.error('Error fetching customer loyalty status:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});


// -------------------------------------------------------------
// BOOKING AUDIT & PAYMENT ATTEMPTS LOGS
// -------------------------------------------------------------
app.post('/api/booking-logs', async (req, res) => {
  try {
    const {
      logId,
      customerName,
      customerEmail,
      customerPhone,
      venueName,
      courtNames,
      bookingDate,
      timeSlots,
      totalAmount,
      paymentMethod,
      referenceNumber,
      stage,
      errorMessage,
      metadata
    } = req.body;

    if (logId) {
      const updateQuery = `
        UPDATE pickle_booking_logs
        SET 
          customer_name = COALESCE($1, customer_name),
          customer_email = COALESCE($2, customer_email),
          customer_phone = COALESCE($3, customer_phone),
          reference_number = COALESCE($4, reference_number),
          stage = COALESCE($5, stage),
          error_message = COALESCE($6, error_message),
          total_amount = COALESCE($7, total_amount),
          metadata = COALESCE($8, metadata),
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $9
        RETURNING *
      `;
      const result = await pool.query(updateQuery, [
        customerName || null,
        customerEmail || null,
        customerPhone || null,
        referenceNumber || null,
        stage || null,
        errorMessage || null,
        totalAmount ? parseFloat(totalAmount) : null,
        metadata ? JSON.stringify(metadata) : null,
        logId
      ]);
      if (result.rows.length > 0) {
        return res.json({ success: true, log: result.rows[0] });
      }
    }

    const insertQuery = `
      INSERT INTO pickle_booking_logs (
        customer_name, customer_email, customer_phone, venue_name,
        court_names, booking_date, time_slots, total_amount,
        payment_method, reference_number, stage, error_message, metadata
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
      RETURNING *
    `;
    const result = await pool.query(insertQuery, [
      customerName || '',
      customerEmail || '',
      customerPhone || '',
      venueName || '',
      courtNames || '',
      bookingDate || null,
      timeSlots || '',
      totalAmount ? parseFloat(totalAmount) : 0,
      paymentMethod || 'GCash',
      referenceNumber || null,
      stage || 'PAYMENT_VIEWED',
      errorMessage || null,
      metadata ? JSON.stringify(metadata) : null
    ]);

    res.json({ success: true, log: result.rows[0] });
  } catch (error) {
    console.error('Error logging booking attempt:', error);
    res.status(500).json({ success: false, message: 'Failed to record booking log' });
  }
});

app.get('/api/booking-logs', async (req, res) => {
  try {
    const { email, phone, ref, venue, date, limit } = req.query;
    let query = `SELECT * FROM pickle_booking_logs WHERE 1=1`;
    const params = [];

    if (email) {
      params.push(`%${email.trim().toLowerCase()}%`);
      query += ` AND LOWER(customer_email) LIKE ${params.length}`;
    }
    if (phone) {
      params.push(`%${phone.trim()}%`);
      query += ` AND customer_phone LIKE ${params.length}`;
    }
    if (ref) {
      params.push(`%${ref.trim()}%`);
      query += ` AND reference_number ILIKE ${params.length}`;
    }
    if (venue) {
      params.push(`%${venue.trim().toLowerCase()}%`);
      query += ` AND LOWER(venue_name) LIKE ${params.length}`;
    }
    if (date) {
      params.push(date);
      query += ` AND booking_date = ${params.length}::date`;
    }

    params.push(parseInt(limit) || 100);
    query += ` ORDER BY created_at DESC LIMIT ${params.length}`;

    const result = await pool.query(query, params);
    res.json({ success: true, logs: result.rows });
  } catch (error) {
    console.error('Error fetching booking logs:', error);
    res.status(500).json({ success: false, message: 'Failed to fetch logs' });
  }
});


// Catch-all route for React Router (must be the LAST route)

app.get('*', (req, res) => {
  if (fs.existsSync(path.join(frontendDistPath, 'index.html'))) {
    res.sendFile(path.join(frontendDistPath, 'index.html'));
  } else {
    res.status(404).send('Frontend build not found. Please run "npm run build" in the root directory.');
  }
});

// Initialize clinic settings table + seed defaults, then start server
initClinicSettings()
  .then(() => loadSettings())
  .then(async () => {
    // Rider notifications table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS rider_notifications (
        id SERIAL PRIMARY KEY,
        rider_id INTEGER,
        title VARCHAR(255),
        message TEXT,
        type VARCHAR(50) DEFAULT 'system',
        is_read BOOLEAN DEFAULT false,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Trip Chat Messages table
    await pool.query(`
      CREATE TABLE IF NOT EXISTS trip_messages (
        id SERIAL PRIMARY KEY,
        trip_id INTEGER,
        sender_type VARCHAR(20), -- 'rider' or 'passenger'
        sender_id INTEGER,
        message TEXT,
        is_read BOOLEAN DEFAULT false,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);

    console.log('Clinic settings loaded.');
    server.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  })
  .catch(err => {
    console.error('Settings init error:', err);
    server.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  });

