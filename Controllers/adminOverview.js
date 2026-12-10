const { Op } = require("sequelize");
const db = require("../models");

const {
    Wallet,
    Transaction,
    Escrow,
    PaymentVerification,
    User,
} = db;

// Resolve an existing model attribute without assuming every model
// uses exactly the same naming convention.
const getField = (model, candidates) => {
    if (!model) return null;

    const attributes = model.rawAttributes || {};

    return candidates.find((field) => attributes[field]) || null;
};

const getAmount = (transaction, field) => {
    return Number(transaction[field] || 0);
};

const sumModel = async (model, field, where = {}) => {
    if (!model || !field) return 0;

    const result = await model.sum(field, { where });

    return Number(result || 0);
};

const countModel = async (model, where = {}) => {
    if (!model) return 0;

    return model.count({ where });
};

const getAdminOverview = async (req, res) => {
    try {
        const now = new Date();

        // Date ranges
        const thirtyDaysAgo = new Date(now);
        thirtyDaysAgo.setDate(now.getDate() - 30);

        const sixtyDaysAgo = new Date(now);
        sixtyDaysAgo.setDate(now.getDate() - 60);

        const fourteenDaysAgo = new Date(now);
        fourteenDaysAgo.setDate(now.getDate() - 13);
        fourteenDaysAgo.setHours(0, 0, 0, 0);

        // Resolve model fields
        const walletBalanceField = getField(Wallet, [
            "availableBalance",
            "balance",
        ]);

        const transactionAmountField = getField(Transaction, [
            "amount",
            "amountKobo",
            "amount_kobo",
        ]);

        const transactionDateField = getField(Transaction, [
            "createdAt",
            "created_at",
        ]);

        const transactionStatusField = getField(Transaction, [
            "status",
        ]);

        const transactionRefField = getField(Transaction, [
            "reference",
            "transactionReference",
            "ref",
        ]);

        const transactionDescriptionField = getField(Transaction, [
            "description",
            "purpose",
            "narration",
        ]);

        const escrowAmountField = getField(Escrow, [
            "amount",
            "amountKobo",
            "fundedAmount",
            "totalAmount",
        ]);

        const escrowStatusField = getField(Escrow, [
            "status",
        ]);

        const verificationStatusField = getField(
            PaymentVerification,
            ["status"]
        );

        // Only count successful transactions in transaction volume.
        // Adjust these values if your Transaction model uses other statuses.
        const successfulStatuses = [
            "successful",
            "success",
            "completed",
            "settled",
        ];

        const transactionWhere = transactionStatusField
            ? {
                [transactionStatusField]: {
                    [Op.in]: successfulStatuses,
                },
            }
            : {};

        // Current 30-day transaction volume
        const currentVolume = await sumModel(
            Transaction,
            transactionAmountField,
            {
                ...transactionWhere,
                [transactionDateField || "createdAt"]: {
                    [Op.gte]: thirtyDaysAgo,
                },
            }
        );

        // Previous 30-day transaction volume
        const previousVolume = await sumModel(
            Transaction,
            transactionAmountField,
            {
                ...transactionWhere,
                [transactionDateField || "createdAt"]: {
                    [Op.gte]: sixtyDaysAgo,
                    [Op.lt]: thirtyDaysAgo,
                },
            }
        );

        // Percentage change
        let volumeChangePct = 0;

        if (previousVolume > 0) {
            volumeChangePct =
                ((currentVolume - previousVolume) / previousVolume) * 100;
        } else if (currentVolume > 0) {
            volumeChangePct = 100;
        }

        // Platform wallet balance
        const platformBalance = await sumModel(
            Wallet,
            walletBalanceField
        );

        // Escrow held
        const escrowWhere = escrowStatusField
            ? {
                [escrowStatusField]: {
                    [Op.in]: ["funded", "held", "active"],
                },
            }
            : {};

        const escrowHeld = await sumModel(
            Escrow,
            escrowAmountField,
            escrowWhere
        );

        const escrowWallets = await countModel(
            Escrow,
            escrowWhere
        );

        // Pending payment verification
        const pendingPaymentVerification = verificationStatusField
            ? await countModel(PaymentVerification, {
                [verificationStatusField]: {
                    [Op.in]: ["pending", "processing"],
                },
            })
            : 0;

        // Pending user identity verification
        const userVerificationField = getField(User, [
            "verificationStatus",
            "kycStatus",
            "identityStatus",
        ]);

        const pendingIdentityVerification = userVerificationField
            ? await countModel(User, {
                [userVerificationField]: {
                    [Op.in]: ["pending", "submitted", "under_review"],
                },
            })
            : 0;

        const pendingVerification =
            pendingPaymentVerification + pendingIdentityVerification;

        // Last 14 days of transaction activity
        const trendTransactions = await Transaction.findAll({
            where: {
                ...transactionWhere,
                [transactionDateField || "createdAt"]: {
                    [Op.gte]: fourteenDaysAgo,
                },
            },
            attributes: [
                transactionAmountField,
                transactionDateField || "createdAt",
            ],
            order: [
                [transactionDateField || "createdAt", "ASC"],
            ],
            raw: true,
        });

        // Generate 14 daily totals, including days with no transactions.
        const dailyTotals = {};

        for (let i = 0; i < 14; i++) {
            const date = new Date(fourteenDaysAgo);
            date.setDate(date.getDate() + i);

            const key = date.toISOString().slice(0, 10);
            dailyTotals[key] = 0;
        }

        for (const transaction of trendTransactions) {
            const date = new Date(
                transaction[transactionDateField || "createdAt"]
            );

            const key = date.toISOString().slice(0, 10);

            if (dailyTotals[key] !== undefined) {
                dailyTotals[key] += getAmount(
                    transaction,
                    transactionAmountField
                );
            }
        }

        const volumeTrend = Object.entries(dailyTotals).map(
            ([date, amount]) => ({
                date,
                amount,
            })
        );

        // Recent transactions (existing Transaction model)
        const recentRows = await Transaction.findAll({
            attributes: [
                "id",
                ...(transactionRefField ? [transactionRefField] : []),
                ...(transactionDescriptionField
                    ? [transactionDescriptionField]
                    : []),
                ...(transactionAmountField ? [transactionAmountField] : []),
                ...(transactionStatusField ? [transactionStatusField] : []),
                transactionDateField || "createdAt",
            ],
            order: [
                [transactionDateField || "createdAt", "DESC"],
            ],
            limit: 5,
            raw: true,
        });

        const recentTransactions = recentRows.map((transaction) => ({
            id: transaction.id,
            ref: transactionRefField
                ? transaction[transactionRefField]
                : String(transaction.id),
            job: transactionDescriptionField
                ? transaction[transactionDescriptionField]
                : "Transaction",
            date: transaction[transactionDateField || "createdAt"],
            amount: transactionAmountField
                ? getAmount(transaction, transactionAmountField)
                : 0,
            status: transactionStatusField
                ? transaction[transactionStatusField]
                : "unknown",
        }));

        return res.status(200).json({
            success: true,
            message: "Admin overview retrieved successfully",

            data: {
                stats: {
                    platformBalance,
                    volume30d: currentVolume,
                    volumeChangePct: Number(volumeChangePct.toFixed(2)),
                    escrowHeld,
                    escrowWallets,
                    pendingVerification,
                },

                volumeTrend,

                recentTransactions,

                verification: {
                    pendingPayments: pendingPaymentVerification,
                    pendingIdentity: pendingIdentityVerification,
                },
            },
        });

    } catch (error) {
        console.error("ADMIN OVERVIEW ERROR:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve admin overview",
            error: process.env.NODE_ENV === "development"
                ? error.message
                : undefined,
        });
    }
};

module.exports = {
    getAdminOverview,
};