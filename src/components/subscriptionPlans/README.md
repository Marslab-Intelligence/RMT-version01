# Subscription Plans Grid (Matiz · Moxen)

An interactive, fluid multi-tier pricing and subscription plans showcase adapted from **Matiz · Moxen**.

## Features

- **Ambient Background Mesh & Aura**: 4 drifting radial gradients with delicate noise grain that subtly animates in the background.
- **Floating 3D Orbs**: Each tier card displays a custom 3D floating orb and orbital ring (`sp-aro` & `sp-esfera`) with ambient lighting and bobbing animation.
- **Kinetic Rolling Odometer Digits (`RollingPrice`)**: When switching between Monthly and Yearly billing cycles, prices roll smoothly through digit reels with staggered spring transitions.
- **Tactile Billing Cycle Switcher**: Interactive segmented switcher with sliding thumb indicator and pulsing "Save 17% (10× mo)" savings chip.
- **Theme Adaptiveness**: Seamless integration with RMT's light and dark themes using CSS design tokens (`--sp-fondo`, `--sp-tinta`, `--sp-hoja`, `.dark`).
- **Interactive Cursor Spotlight**: Moving the pointer across a tier card dynamically shifts the inner specular lighting and ambient mesh blobs with gentle parallax.
- **Multi-State Tier Cards**:
  - `Active Plan` state for current subscriber tier
  - `Request Pending Review` with pulse indicator
  - `Scheduled for Next Cycle` badge
  - Primary `Upgrade` button with glowing shimmer sweep
  - Quick `Downgrade` scheduling action

## Usage

```jsx
import { SubscriptionPlansGrid } from '@/components/subscriptionPlans';

<SubscriptionPlansGrid
  plans={plans}
  currentPlanName={subscription?.plan_name}
  subscription={subscription}
  billingCycle={billingCycle}
  onBillingCycleChange={setBillingCycle}
  planChangeRequest={planChangeRequest}
  onUpgrade={handleOpenUpgrade}
  onDowngrade={handleOpenDowngrade}
/>
```

## Attribution

Adapted from **Matiz · Moxen** for MarsLab Renewal Management & Intelligence Platform.
