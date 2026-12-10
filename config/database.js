
import { MongoClient } from "mongodb";
import "dotenv/config";

const uri = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017";
const dbName = process.env.MONGODB_DB_NAME || "Spendwise_DB";

const client = new MongoClient(uri);

let database;

export async function connectDB() {
    if (database) return database;

    await client.connect();

    database = client.db(dbName);

    console.log(`Connected to MongoDB: ${dbName}`);

    return database;
}

export function getDB() {
    if (!database) {
        throw new Error("Database is not connected. Call connectDB() first.");
    }

    return database;
}

export async function closeDB() {
    await client.close();
    database = null;
}
