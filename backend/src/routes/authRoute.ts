import express from 'express';
import { login, register, getProfile, refresh, logout } from '../controllers/AuthController';
import { requireSameOriginRequest } from '../middlewares/csrf';
import { asyncHandler as h } from '../helpers/http';
import { authenticateToken, approvedUser, authorizeRoles } from '../middlewares/auth';
import { getAllUsers } from '../controllers/AdminController';
import { validate } from '../middlewares/validate';
import { registerSchema, loginSchema } from '../schemas/auth';

const router = express.Router();

router.post('/register', validate({ body: registerSchema }), register);

router.post('/login', validate({ body: loginSchema }), login);

router.post('/refresh', requireSameOriginRequest, h(refresh));

router.post('/logout', requireSameOriginRequest, h(logout));

router.get('/profile', authenticateToken, approvedUser, getProfile);

router.get('/dashboard', authenticateToken, approvedUser, authorizeRoles(['admin']), getAllUsers);

export default router;