const prisma = require("../lib/prisma");

const getAdminOverview = async (req, res) => {
    try {
        const now = new Date();

        // Date ranges
        const thirtyDaysAgo = new Date(now);
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

        const sixtyDaysAgo = new Date(now);
        sixtyDaysAgo.setDate(sixtyDaysAgo.getDate() - 60);

        const fourteenDaysAgo = new Date(now);
        fourteenDaysAgo.setDate(fourteenDaysAgo.getDate() - 13);
        fourteenDaysAgo.setUTCHours(0, 0, 0, 0);

        // Only use statuses that exist in TransactionStatus.
        const successfulStatuses = ["success", "completed"];

        // Dashboard figures are shown in NGN.
        const currencyFilter = { currency: "NGN" };

        const transactionSuccessFilter = {
            ...currencyFilter,
            status: {
                in: successfulStatuses,
            },
        };

        // Run independent database queries together.
        const [
            walletResult,
            currentVolumeResult,
            previousVolumeResult,
            escrowResult,
            escrowCount,
            pendingPayments,
            trendTransactions,
            recentRows,
        ] = await Promise.all([

            // Total spendable NGN wallet balance.
            prisma.wallet.aggregate({
                where: {
                    currency: "NGN",
                    isActive: true,
                },
                _sum: {
                    availableBalance: true,
                },
            }),

            // Successful transaction volume in the last 30 days.
            prisma.transaction.aggregate({
                where: {
                    ...transactionSuccessFilter,
                    createdAt: {
                        gte: thirtyDaysAgo,
                    },
                },
                _sum: {
                    amount: true,
                },
            }),

            // Successful transaction volume in the previous 30 days.
            prisma.transaction.aggregate({
                where: {
                    ...transactionSuccessFilter,
                    createdAt: {
                        gte: sixtyDaysAgo,
                        lt: thirtyDaysAgo,
                    },
                },
                _sum: {
                    amount: true,
                },
            }),

            // Amount currently held in active NGN escrows.
            prisma.escrow.aggregate({
                where: {
                    currency: "NGN",
                    status: {
                        in: [
                            "PARTIALLY_FUNDED",
                            "FUNDED",
                            "DELIVERED",
                            "RECEIVED",
                            "DISPUTED",
                        ],
                    },
                },
                _sum: {
                    currentBalance: true,
                },
            }),

            // Number of active NGN escrows.
            prisma.escrow.count({
                where: {
                    currency: "NGN",
                    status: {
                        in: [
                            "PARTIALLY_FUNDED",
                            "FUNDED",
                            "DELIVERED",
                            "RECEIVED",
                            "DISPUTED",
                        ],
                    },
                },
            }),

            // Pending payment verifications.
            prisma.paymentVerification.count({
                where: {
                    status: "pending",
                },
            }),

            // Transactions used to build the 14-day chart.
            prisma.transaction.findMany({
                where: {
                    ...transactionSuccessFilter,
                    createdAt: {
                        gte: fourteenDaysAgo,
                    },
                },
                select: {
                    amount: true,
                    createdAt: true,
                },
                orderBy: {
                    createdAt: "asc",
                },
            }),

            // Five most recent transactions, regardless of status.
            prisma.transaction.findMany({
                take: 5,
                orderBy: {
                    createdAt: "desc",
                },
                select: {
                    id: true,
                    reference: true,
                    description: true,
                    amount: true,
                    status: true,
                    createdAt: true,
                },
            }),
        ]);

        // Convert Prisma Decimal values to JavaScript numbers.
        const platformBalance = Number(
            walletResult._sum.availableBalance || 0
        );

        const currentVolume = Number(
            currentVolumeResult._sum.amount || 0
        );

        const previousVolume = Number(
            previousVolumeResult._sum.amount || 0
        );

        const escrowHeld = Number(
            escrowResult._sum.currentBalance || 0
        );

        // Calculate percentage change.
        let volumeChangePct = 0;

        if (previousVolume > 0) {
            volumeChangePct =
                ((currentVolume - previousVolume) / previousVolume) * 100;
        } else if (currentVolume > 0) {
            volumeChangePct = 100;
        }

        // Build the daily volume trend.
        const dailyTotals = {};

        for (let i = 0; i < 14; i++) {
            const date = new Date(fourteenDaysAgo);
            date.setUTCDate(date.getUTCDate() + i);

            const key = date.toISOString().slice(0, 10);
            dailyTotals[key] = 0;
        }

        for (const transaction of trendTransactions) {
            const key = transaction.createdAt
                .toISOString()
                .slice(0, 10);

            if (dailyTotals[key] !== undefined) {
                dailyTotals[key] += Number(transaction.amount || 0);
            }
        }

        const volumeTrend = Object.entries(dailyTotals).map(
            ([date, amount]) => ({
                date,
                amount,
            })
        );

        // Format recent transactions for the frontend.
        const recentTransactions = recentRows.map((transaction) => ({
            id: transaction.id,
            ref: transaction.reference || `TX-${transaction.id}`,
            job: transaction.description || "Transaction",
            date: transaction.createdAt,
            amount: Number(transaction.amount || 0),
            status: transaction.status,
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
                    escrowWallets: escrowCount,

                    // User model currently has no identity/KYC status field.
                    pendingVerification: pendingPayments,
                },

                volumeTrend,

                recentTransactions,

                verification: {
                    pendingPayments,
                    pendingIdentity: 0,
                },
            },
        });

    } catch (error) {
        console.error("ADMIN OVERVIEW ERROR:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve admin overview",
            error:
                process.env.NODE_ENV === "development"
                    ? error.message
                    : undefined,
        });
    }
};

module.exports = {
    getAdminOverview,
};