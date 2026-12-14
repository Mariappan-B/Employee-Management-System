import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import authRoutes from './routes/auth.routes.js';
import employeeRoutes from './routes/employees.routes.js';
import departmentRoutes from './routes/departments.routes.js';
import dashboardRoutes from './routes/dashboard.routes.js';
import userRoutes from './routes/users.routes.js';
import profileRoutes from './routes/profile.routes.js';
import auditRoutes from './routes/audit.routes.js';
import settingsRoutes from './routes/settings.routes.js';
import { requestId } from './middleware/requestId.js';
import { csrfProtection } from './middleware/csrf.js';
import { createRateLimiter } from './middleware/rateLimit.js';
import { errorHandler, notFound } from './middleware/errors.js';
import { sendSuccess } from './utils/response.js';

const app = express();

app.disable('x-powered-by');
if (env.trustProxy > 0) app.set('trust proxy', env.trustProxy);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'same-site' }
  })
);

app.use(
  cors({
    origin(origin, callback) {
      // Requests without an Origin header (server-to-server, curl, health
      // checks) are allowed; browsers always send one for cross-origin calls.
      if (!origin || env.clientOrigins.includes(origin)) return callback(null, true);
      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-CSRF-Token', 'X-Requested-With'],
    maxAge: 600
  })
);

app.use(express.json({ limit: env.requestBodyLimit }));
app.use(cookieParser());
app.use(requestId);

const apiLimiter = createRateLimiter({
  windowMs: env.rateLimit.api.windowMs,
  max: env.rateLimit.api.max,
  keyPrefix: 'api',
  message: 'Too many requests. Please slow down and try again shortly.'
});

app.use('/api', apiLimiter);
app.use('/api', csrfProtection);

app.get('/api/health', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  return sendSuccess(res, {
    status: 'ok',
    message: 'Employee Management API is running.',
    environment: env.nodeEnv
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/users', userRoutes);
app.use('/api/employees', employeeRoutes);
app.use('/api/departments', departmentRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/audit-logs', auditRoutes);
app.use('/api/settings', settingsRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;
