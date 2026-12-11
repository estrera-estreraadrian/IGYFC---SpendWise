
import { apiError } from "../utility/apiError.js";

export function dayStart(value) {
    const date = new Date(value);
    date.setHours(0, 0, 0, 0);
    return date;
}

export function monthStart(value) {
    const date = new Date(value);
    date.setDate(1);
    date.setHours(0, 0, 0, 0);
    return date;
}

export function addMonth(value, months) {
    const date = new Date(value);
    const day = date.getDate();

    date.setDate(1);
    date.setMonth(date.getMonth() + months);

    const lastDay = new Date(
        date.getFullYear(),
        date.getMonth() + 1,
        0
    ).getDate();

    date.setDate(Math.min(day, lastDay));

    return date;
}

export function setFrequency(value, frequency) {
    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        throw new apiError(400, "Invalid Date");
    }

    switch (frequency) {
        case "DAILY":
            date.setDate(date.getDate() + 1);
            break;

        case "WEEKLY":
            date.setDate(date.getDate() + 7);
            break;

        case "MONTHLY":
            return addMonth(date, 1).toISOString();

        case "YEARLY": {
            const month = date.getMonth();
            const day = date.getDate();

            date.setDate(1);
            date.setFullYear(date.getFullYear() + 1);

            const lastDay = new Date(
                date.getFullYear(),
                month + 1,
                0
            ).getDate();

            date.setMonth(month);
            date.setDate(Math.min(day, lastDay));
            break;
        }

        default:
            throw new apiError(400, "Invalid Frequency");
    }

    return date.toISOString();
}

export function dateWithin(date, startDate, endDate) {
    const time = new Date(date).getTime();

    return (
        time >= new Date(startDate).getTime() &&
        time <= new Date(endDate).getTime()
    );
}

export function getRange(period, now = new Date()) {
    const currentStart = dayStart(now);
    let previousStart;

    switch (period) {
        case "DAY":
            previousStart = new Date(currentStart);
            previousStart.setDate(previousStart.getDate() - 1);
            break;

        case "WEEK": {
            const day = (currentStart.getDay() + 6) % 7;

            currentStart.setDate(currentStart.getDate() - day);

            previousStart = new Date(currentStart);
            previousStart.setDate(previousStart.getDate() - 7);
            break;
        }

        case "MONTH":
            currentStart.setDate(1);

            previousStart = new Date(currentStart);
            previousStart.setMonth(previousStart.getMonth() - 1);
            break;

        case "YEAR":
            currentStart.setMonth(0, 1);

            previousStart = new Date(currentStart);
            previousStart.setFullYear(previousStart.getFullYear() - 1);
            break;

        default:
            throw new apiError(400, "Invalid Period: " + period);
    }

    return {
        currentStart,
        currentEnd: new Date(now),
        previousStart,
        previousEnd: new Date(currentStart.getTime() - 1)
    };
}
