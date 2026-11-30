---
name: notchpay-no-private-key
description: NotchPay payments work fine without a private key - user has never needed one
metadata:
  type: feedback
---

NotchPay fonctionne sans clé privée (NOTCHPAY_PRIVATE_KEY). L'utilisateur n'en a jamais eu besoin pour que les paiements passent.

**Why:** L'utilisateur a confirmé que ses intégrations NotchPay précédentes (ex: Mika-Portfolio) fonctionnent avec seulement la clé publique.

**How to apply:** Ne pas insister sur le remplissage de NOTCHPAY_PRIVATE_KEY dans .env.local. Le webhook et l'initialisation de paiement fonctionnent avec la clé publique seule.
