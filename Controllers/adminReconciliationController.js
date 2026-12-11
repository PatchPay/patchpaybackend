
const prisma = require("../lib/prisma");

const toNumber = (value) => Number(value || 0);

const getDateFilter = (query) => {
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

const getDiscrepancies = async (query = {}) => {
  const dateFilter = getDateFilter(query);

  const [deposits, withdrawals] = await Promise.all([
    prisma.depositPayment.findMany({
      where: dateFilter,
      orderBy: { createdAt: "desc" },
      take: 1000,
    }),
    prisma.withdrawalPayment.findMany({
      where: dateFilter,
      orderBy: { createdAt: "desc" },
      take: 1000,
    }),
  ]);

  const transactionIds = [
    ...deposits.map((item) => item.transactionId),
    ...withdrawals.map((item) => item.transactionId),
  ].filter(Boolean);

  const transactions = transactionIds.length
    ? await prisma.transaction.findMany({
        where: { id: { in: transactionIds } },
      })
    : [];

  const transactionMap = new Map(
    transactions.map((transaction) => [transaction.id, transaction])
  );

  const results = [];

  const inspect = (record, type) => {
    const transaction = record.transactionId
      ? transactionMap.get(record.transactionId)
      : null;

    const issues = [];

    if (!transaction) {
      issues.push("missing_transaction");
    } else {
      if (
        Math.abs(
          toNumber(record.amount) - toNumber(transaction.amount)
        ) > 0.01
      ) {
        issues.push("amount_mismatch");
      }

      const recordStatus = String(record.status || "").toLowerCase();
      const transactionStatus = String(transaction.status || "").toLowerCase();

      const successful = ["success", "successful", "completed"];

      const bothSuccessful =
        successful.includes(recordStatus) &&
        successful.includes(transactionStatus);

      if (!bothSuccessful && recordStatus !== transactionStatus) {
        issues.push("status_mismatch");
      }
    }

    results.push({
      id: record.id,
      type,
      reference: record.transactionRef,
      amount: toNumber(record.amount),
      recordStatus: record.status,
      transactionStatus: transaction?.status || null,
      transactionId: record.transactionId || null,
      createdAt: record.createdAt,
      issues,
      reconciled: issues.length === 0,
    });
  };

  deposits.forEach((item) => inspect(item, "deposit"));
  withdrawals.forEach((item) => inspect(item, "withdrawal"));

  return results;
};

exports.getReconciliation = async (req, res) => {
  try {
    const records = await getDiscrepancies(req.query);

    const type = req.query.type;
    const status = req.query.status;

    let filtered = records;

    if (type && type !== "all") {
      filtered = filtered.filter((item) => item.type === type);
    }

    if (status === "matched") {
      filtered = filtered.filter((item) => item.reconciled);
    } else if (status === "mismatched") {
      filtered = filtered.filter((item) => !item.reconciled);
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    const total = filtered.length;
    const start = (page - 1) * limit;

    return res.json({
      success: true,
      summary: {
        total: records.length,
        matched: records.filter((item) => item.reconciled).length,
        mismatched: records.filter((item) => !item.reconciled).length,
      },
      items: filtered.slice(start, start + limit),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error("Reconciliation error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve reconciliation records",
      error: error.message,
    });
  }
};

exports.getReconciliationById = async (req, res) => {
  try {
    const records = await getDiscrepancies({});
    const record = records.find((item) => item.id === req.params.id);

    if (!record) {
      return res.status(404).json({
        success: false,
        message: "Reconciliation record not found",
      });
    }

    return res.json({
      success: true,
      item: record,
    });
  } catch (error) {
    console.error("Reconciliation detail error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to retrieve reconciliation record",
    });
  }
};
