# Subscription plans

The plans section of the Billing page.

- `SubscriptionPlansGrid` — the section: header, billing-cycle switch and one card per tier (the `trial` plan is hidden).
  The saving shown on the switch is computed from the plans' monthly and yearly prices.
- `CycleSwitch` — Monthly / Yearly. The thumb is a copy of the labels in reverse colours clipped to a pill; its two
  edges are two springs (the leading one stiffer), so the pill stretches as it travels and the text flips where it passes.
- `PriceDrums` — each price digit is a 0–9 drum repeated three times (monthly on the second turn, yearly on the third), so
  every change rolls nearly a full turn, staggered left to right and card by card.
- `PlanCard` — a flat card; the plan you are on is featured in reverse colours. Prices are always per month: in yearly the
  monthly price is struck through, the billing line shows the yearly total and the tag shows the yearly saving.
- `plans.css` — all colours are tokens (`--sp-*`) redefined under `.dark`; reduced motion makes everything change at once.

```jsx
<SubscriptionPlansGrid
  plans={plans}                       // [{ name, display_name, price_monthly, price_yearly, max_renewals, max_users, max_departments, features }]
  currentPlanName={subscription?.plan_name}
  subscription={subscription}         // scheduled_plan_name marks a scheduled downgrade
  billingCycle={billingCycle}         // 'monthly' | 'yearly'
  onBillingCycleChange={setBillingCycle}
  planChangeRequest={planChangeRequest}
  onUpgrade={handleOpenUpgrade}
  onDowngrade={handleOpenDowngrade}
/>
```
