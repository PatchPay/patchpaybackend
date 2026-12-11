
const prisma = require("../lib/prisma");

const getRange = (query) => {
  const createdAt = {};

  if (query.from) {
    const from = new Date(query.from);
    if (!Number.isNaN(from.getTime())) createdAt.gte = from;
  }

  if (query.to) {
    const to = new Date(query.to);
    if (!Number.isNaN(to.getTime())) {
      to.setHours(23, 59, 59, 999);
      createdAt.lte = to;
    }
  }

  return Object.keys(createdAt).length ? { createdAt } : {};
};

const amount = (value) => Number(value || 0);

exports.getReportsOverview = async (req, res) => {
  try {
    const where = getRange(req.query);

    const transactions = await prisma.transaction.findMany({
      where,
      orderBy: { createdAt: "asc" },
    });

    const successful = transactions.filter((item) =>
      ["success", "completed"].includes(
        String(item.status).toLowerCase()
      )
    );

    const pending = transactions.filter((item) =>
      ["pending", "processing", "pending_verification"].includes(
        String(item.status).toLowerCase()
      )
    );

    const failed = transactions.filter((item) =>
      ["failed", "reversed"].includes(
        String(item.status).toLowerCase()
      )
    );

    const successfulVolume = successful.reduce(
      (total, item) => total + amount(item.amount),
      0
    );

    const pendingVolume = pending.reduce(
      (total, item) => total + amount(item.amount),
      0
    );

    const dailyMap = new Map();
    const typeMap = new Map();

    transactions.forEach((item) => {
      const date = new Date(item.createdAt).toISOString().slice(0, 10);

      if (!dailyMap.has(date)) {
        dailyMap.set(date, {
          date,
          count: 0,
          volume: 0,
        });
      }

      const day = dailyMap.get(date);
      day.count += 1;
      day.volume += amount(item.amount);

      const type = item.type || "unknown";

      if (!typeMap.has(type)) {
        typeMap.set(type, {
          type,
          count: 0,
          volume: 0,
        });
      }

      const group = typeMap.get(type);
      group.count += 1;
      group.volume += amount(item.amount);
    });

    return res.json({
      success: true,
      summary: {
        totalTransactions: transactions.length,
        successfulTransactions: successful.length,
        pendingTransactions: pending.length,
        failedTransactions: failed.length,
        successfulVolume,
        pendingVolume,
        averageTransaction:
          successful.length
            ? successfulVolume / successful.length
            : 0,
      },
      dailyTrend: Array.from(dailyMap.values()),
      transactionBreakdown: Array.from(typeMap.values()),
    });
  } catch (error) {
    console.error("Reports overview error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to generate reports",
      error: error.message,
    });
  }
};

exports.getReportTransactions = async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));

    const where = getRange(req.query);

    if (req.query.status && req.query.status !== "all") {
      where.status = req.query.status;
    }

    if (req.query.type && req.query.type !== "all") {
      where.type = req.query.type;
    }

    const [items, total] = await Promise.all([
      prisma.transaction.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.transaction.count({ where }),
    ]);

    return res.json({
      success: true,
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error("Report transactions error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve report transactions",
      error: error.message,
    });
  }
};
