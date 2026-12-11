
const prisma = require("../lib/prisma");

exports.getOperationsStats = async (req, res) => {
  try {
    const [
      pendingTransactions,
      pendingDeposits,
      pendingWithdrawals,
      pendingVerifications,
    ] = await Promise.all([
      prisma.transaction.count({
        where: {
          status: {
            in: ["pending", "processing", "pending_verification"],
          },
        },
      }),
      prisma.depositPayment.count({
        where: { status: "pending" },
      }),
      prisma.withdrawalPayment.count({
        where: {
          status: { in: ["initiated", "pending", "processing"] },
        },
      }),
      prisma.paymentVerification.count({
        where: { status: "pending" },
      }),
    ]);

    return res.json({
      success: true,
      stats: {
        pendingTransactions,
        pendingDeposits,
        pendingWithdrawals,
        pendingVerifications,
        total:
          pendingTransactions +
          pendingDeposits +
          pendingWithdrawals +
          pendingVerifications,
      },
    });
  } catch (error) {
    console.error("Operations stats error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve operations statistics",
      error: error.message,
    });
  }
};

exports.getOperations = async (req, res) => {
  try {
    const [
      transactions,
      deposits,
      withdrawals,
      verifications,
    ] = await Promise.all([
      prisma.transaction.findMany({
        where: {
          status: {
            in: ["pending", "processing", "pending_verification"],
          },
        },
        orderBy: { createdAt: "desc" },
        take: 300,
      }),
      prisma.depositPayment.findMany({
        where: { status: "pending" },
        orderBy: { createdAt: "desc" },
        take: 300,
      }),
      prisma.withdrawalPayment.findMany({
        where: {
          status: { in: ["initiated", "pending", "processing"] },
        },
        orderBy: { createdAt: "desc" },
        take: 300,
      }),
      prisma.paymentVerification.findMany({
        where: { status: "pending" },
        orderBy: { createdAt: "desc" },
        take: 300,
      }),
    ]);

    const items = [
      ...transactions.map((item) => ({
        id: item.id,
        category: "transaction",
        reference: item.reference,
        amount: Number(item.amount || 0),
        status: item.status,
        currency: item.currency,
        createdAt: item.createdAt,
      })),
      ...deposits.map((item) => ({
        id: item.id,
        category: "deposit",
        reference: item.transactionRef,
        amount: Number(item.amount || 0),
        status: item.status,
        createdAt: item.createdAt,
      })),
      ...withdrawals.map((item) => ({
        id: item.id,
        category: "withdrawal",
        reference: item.transactionRef,
        amount: Number(item.amount || 0),
        status: item.status,
        createdAt: item.createdAt,
      })),
      ...verifications.map((item) => ({
        id: item.id,
        category: "payment_verification",
        reference: item.uprn || item.id,
        amount: Number(item.amount || 0),
        status: item.status,
        createdAt: item.createdAt,
      })),
    ];

    items.sort(
      (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
    );

    const category =
      req.query.category && req.query.category !== "all"
        ? req.query.category
        : null;

    const filtered = category
      ? items.filter((item) => item.category === category)
      : items;

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    const total = filtered.length;

    return res.json({
      success: true,
      items: filtered.slice((page - 1) * limit, page * limit),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error("Operations queue error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve operations queue",
      error: error.message,
    });
  }
};
