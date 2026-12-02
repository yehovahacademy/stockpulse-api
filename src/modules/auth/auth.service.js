import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import prisma from "../../config/db.js";
import env from "../../config/env.js";
import ApiError from "../../utils/ApiError.js";

const normalizeEmail = (email) => email.trim().toLowerCase();

const signToken = (userId) => jwt.sign({ userId }, env.jwtSecret, { expiresIn: env.jwtExpiresIn });

// Never send the password hash to the client
const toSafeUser = ({ passwordHash, ...user }) => user;

//LOGIN SERVICE

export const loginUser = async (email, password) => {
    if (!email || !password) {
        throw new ApiError(400, "Email and password are required");
    }

    const user = await prisma.user.findUnique({
        where: { email: normalizeEmail(email) }
    });

    // Same message for unknown email and wrong password,
    // so the response doesn't reveal which emails are registered.
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
        throw new ApiError(401, "Invalid credentials");
    }

    return { token: signToken(user.id), user: toSafeUser(user) };
};

//REGISTER SERVICE

export const registerUser = async (name, email, password) => {
    if (!name?.trim() || !email || !password) {
        throw new ApiError(400, "Name, email and password are required");
    }
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
        throw new ApiError(400, "Please enter a valid email address");
    }
    if (password.length < 8) {
        throw new ApiError(400, "Password must be at least 8 characters");
    }

    const existingUser = await prisma.user.findUnique({
        where: { email: normalizeEmail(email) }
    });

    if (existingUser) {
        throw new ApiError(409, "User with this email already exists");
    }

    const saltRounds = 10;
    const passwordHash = await bcrypt.hash(password, saltRounds);

    const user = await prisma.user.create({
        data: {
            name: name.trim(),
            email: normalizeEmail(email),
            passwordHash
        }
    });

    // Log the new user straight in
    return { token: signToken(user.id), user: toSafeUser(user) };
};

//CURRENT USER

export const getUserById = async (id) => {
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) throw new ApiError(404, "User not found");
    return toSafeUser(user);
};
