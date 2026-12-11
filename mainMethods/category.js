
import { ObjectId } from "mongodb";
import { getDB } from "../config/database.js";
import { apiError } from "../utility/apiError.js";
import { requireEnum, requireText } from "../utility/validation.js";

// Convert an ID string into a MongoDB ObjectId.
function toObjectId(id, fieldName = "ID") {
    if (typeof id !== "string" || !/^[a-fA-F0-9]{24}$/.test(id)) {
        throw new apiError(400, `Invalid ${fieldName}`);
    }

    return new ObjectId(id);
}

// Convert a MongoDB document into the format used by the application.
function formatCategory(category) {
    return {
        id: category._id.toString(),
        userId: category.userId.toString(),
        name: category.name,
        type: category.type,
        createdAt: category.createdAt
    };
}

// Find a category belonging to the specified user.
async function findOwnedCategory(userId, categoryId) {
    const db = getDB();

    const category = await db.collection("categories").findOne({
        _id: toObjectId(categoryId, "Category ID"),
        userId: toObjectId(userId, "User ID")
    });

    if (!category) {
        throw new apiError(404, "Category not found");
    }

    return category;
}

// CREATE
export async function createCategory(userId, input) {
    const db = getDB();

    const name = requireText(input.name, "Category Name", 60);
    const type = requireEnum(
        input.type,
        ["INCOME", "EXPENSE"],
        "Category Type"
    );

    const newCategory = {
        userId: toObjectId(userId, "User ID"),
        name,
        type,
        createdAt: new Date().toISOString()
    };

    const result = await db.collection("categories").insertOne(newCategory);

    return formatCategory({
        ...newCategory,
        _id: result.insertedId
    });
}

// READ
export async function listCategories(userId) {
    const db = getDB();

    const categories = await db.collection("categories")
        .find({
            userId: toObjectId(userId, "User ID")
        })
        .sort({ name: 1 })
        .toArray();

    return categories.map(formatCategory);
}

// UPDATE
export async function updateCategory(userId, categoryId, input) {
    const db = getDB();

    const category = await findOwnedCategory(userId, categoryId);

    const changes = {};

    if (input.name !== undefined) {
        changes.name = requireText(input.name, "Category Name", 60);
    }

    if (input.type !== undefined) {
        changes.type = requireEnum(
            input.type,
            ["INCOME", "EXPENSE"],
            "Category Type"
        );

        // Prevent changing the type of a category already in use.
        if (changes.type !== category.type) {
            const inUse = await db.collection("transactions").findOne({
                userId: toObjectId(userId, "User ID"),
                categoryId: category._id
            });

            if (inUse) {
                throw new apiError(409, "Category is in use");
            }
        }
    }

    if (Object.keys(changes).length === 0) {
        return formatCategory(category);
    }

    await db.collection("categories").updateOne(
        { _id: category._id },
        { $set: changes }
    );

    return formatCategory({
        ...category,
        ...changes
    });
}

// DELETE
export async function deleteCategory(userId, categoryId) {
    const db = getDB();

    const category = await findOwnedCategory(userId, categoryId);

    const inUse = await db.collection("transactions").findOne({
        userId: toObjectId(userId, "User ID"),
        categoryId: category._id
    });

    if (inUse) {
        throw new apiError(409, "Category is in use");
    }

    await db.collection("categories").deleteOne({
        _id: category._id,
        userId: toObjectId(userId, "User ID")
    });

    return true;
}
