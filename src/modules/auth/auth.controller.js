import { loginUser, registerUser, getUserById } from "./auth.service.js";

// Errors thrown by the service go to the error middleware (Express 5 does this for async handlers)

export const login = async (req, res) => {
    const { email, password } = req.body ?? {};
    const { token, user } = await loginUser(email, password);
    res.status(200).json({ token, user });
};

export const register = async (req, res) => {
    const { name, email, password } = req.body ?? {};
    const { token, user } = await registerUser(name, email, password);
    res.status(201).json({ token, user });
};

export const me = async (req, res) => {
    const user = await getUserById(req.user.id);
    res.status(200).json({ user });
};
