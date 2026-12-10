
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { ObjectId } from "mongodb";

import { getDB } from "../config/database.js";
import { apiError } from "../utility/apiError.js";
import { requireText } from "../utility/validation.js";
import { settings } from "../config/settings.js";

function publicUser(user) {
    return {
        id: user._id.toString(),
        username: user.name,
        email: user.email,
        createdAt: user.createdAt
    };
}

function createToken(userId) {
    return jwt.sign(
        { userId },
        settings.jwtSecret,
        { expiresIn: settings.tokenExpiresIn }
    );
}

export async function register(data) {
    const db = getDB();

    const username = requireText(data.username, "Username", 50);
    const email = requireText(data.email, "Email", 120).toLowerCase();
    const password = data.password;

    if (typeof password !== "string" || password.length < 8) {
        throw new apiError(400, "Password must be 8 or more characters");
    }

    const existing = await db.collection("accounts").findOne({
        $or: [
            { email },
            { name: { $regex: `^${username}$`, $options: "i" } }
        ]
    });

    if (existing) {
        throw new apiError(409, "Account already exists");
    }

    const account = {
        name: username,
        email,
        passwordHash: await bcrypt.hash(password, 10),
        createdAt: new Date().toISOString()
    };

    const result = await db.collection("accounts").insertOne(account);

    const savedAccount = {
        ...account,
        _id: result.insertedId
    };

    const userId = savedAccount._id.toString();

    return {
        user: publicUser(savedAccount),
        token: createToken(userId)
    };
}

export async function login(data) {
    const db = getDB();

    const email = requireText(data.email, "Email", 120).toLowerCase();
    const password = data.password;

    const currentUser = await db.collection("accounts").findOne({ email });

    if (
        !currentUser ||
        !(await bcrypt.compare(String(password || ""), currentUser.passwordHash))
    ) {
        throw new apiError(401, "Invalid email or password");
    }

    const userId = currentUser._id.toString();

    return {
        user: publicUser(currentUser),
        token: createToken(userId)
    };
}

export async function getCurrentUser(userId) {
    const db = getDB();

    if (
        typeof userId !== "string" ||
        !/^[a-fA-F0-9]{24}$/.test(userId)
    ) {
        throw new apiError(401, "Invalid user ID");
    }

    const user = await db.collection("accounts").findOne({
        _id: new ObjectId(userId)
    });

    if (!user) {
        throw new apiError(401, "User not found");
    }

    return publicUser(user);
}
