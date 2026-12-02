import { getDashboardData } from "./dashboard.service.js";

// Errors thrown by the service go to the error middleware

//GET DASHBOARD

export const getDashboard = async (req, res) => {
    const data = await getDashboardData(req.user.id);
    res.status(200).json(data);
};
