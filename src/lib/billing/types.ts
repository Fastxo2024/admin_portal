export type SubscriptionStatus = 'active' | 'trial' | 'grace_period' | 'suspended';

export interface TenantSubscription {
    id: number;
    status: SubscriptionStatus;
    trial_ends_at: Date | null;
    current_period_start: Date | null;
    current_period_end: Date | null;
    grace_period_ends_at: Date | null;
    auto_pay: boolean;
}

export interface TenantInvoice {
    id: number;
    tenant_subscription_id: number;
    period_start: string; // YYYY-MM-DD
    period_end: string;
    total_amount: number;
    status: 'pending' | 'paid' | 'void' | 'failed';
    details: string; // JSON string
}
