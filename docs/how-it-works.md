# How Tego works

_[Versión en español](how-it-works.es.md)_

This guide is for people who use Tego. It explains what Tego does with what you enter, what it doesn't do, and the
small behaviours that can surprise you.

1. [Accounts and deposits](#1-accounts-and-deposits)
2. [Coverage](#2-coverage)
3. [Your own coverage](#3-your-own-coverage)
4. [When an institution fails](#4-when-an-institution-fails)
5. [Debts](#5-debts)
6. [Alerts](#6-alerts)
7. [Glossary](#7-glossary)

**Before you start**

- Tego shows data and does the math. It doesn't give investment advice or tell you where to move your money.
- Tego doesn't connect to your bank. It only knows what you enter.
- Coverage amounts are estimates. If an institution fails, the authority sets the final ones.
- **[unconfirmed]** marks a legal figure or rule that a person hasn't yet confirmed against an official source. The app
  marks them too. _[Full list](verification.md)._

**Try it with example data.** On the home page, while you have no accounts, or at the end of **Your data**, you can open
an example for Paraguay or the United States. It's a separate household with invented banks and amounts, so it never
mixes with yours. You can change anything in it, go back to your household whenever you want, or delete the example.
You can have one at a time: to see the other country's, delete the one you have first. _Design note: [example data](adr/0032-demo-data.md)._

**Work out your coverage without an account.** The coverage calculator is open to anyone, at `/calculator` or from the
sign-in page. You enter what you have at each institution and see how much is covered, using the same rules as the rest
of Tego. What you type never leaves your device, so nothing is saved: if you reload the page, you start again. Whoever
runs a private installation can turn it off. _Design note: [public calculator](adr/0034-public-coverage-calculator.md)._

## 1. Accounts and deposits

An **account** belongs to an institution, or to none if it's cash at home. Inside it you add **products**: deposits,
savings, bonds, funds or debts.

**Institutions.** Paraguay's are already listed. For the United States, choose another
institution and the country, and search the official list of insured banks.
_Design note: [institution directory](adr/0035-institution-directory.md)._ Credit unions and brokers aren't on it, so you type those. An institution you add is seen
only by your household, and Tego works out its insurance from the **type and country** you choose. If you say "bank" when
it's a cooperative, the coverage will be wrong. For now the only countries are Paraguay and the United States.

**Two ways to add a deposit or bond**

|                          | With terms                          | Balance only                        |
| ------------------------ | ----------------------------------- | ----------------------------------- |
| What you enter           | Principal, rate, dates and payments | What you have on a date             |
| Interest                 | Worked out every day                | Only what you enter                 |
| Payment calendar         | Yes                                 | No                                  |
| Late payments and return | Yes                                 | No                                  |
| Keeping it up to date    | Record each payment you receive     | Enter a new balance when it changes |

- A balance doesn't grow by itself, even if you enter a rate.
- Tego fills in the usual terms for some products. They're a starting point **[unconfirmed]**: check them against your
  certificate.

**Who issued it.** If you keep a deposit or bond at a broker, say which institution issued it. That's the one that owes
you the money, so its insurance, its cap and its failure are the ones that count. If you leave it empty, Tego uses the
account's institution. You can change it later, except while the issuer is marked as failed.

**Payments**

- A payment is **late** the day after its due date and **not received** after more than 30 days. If part of it arrived,
  it's **partial**.
- Tax withheld counts as part of the payment, but lowers your return.
- When you record a payment, it leaves the deposit but **isn't added to another account**. Update the balance of the
  account where it arrived, or your net worth will be short by that amount.
- A payment that never arrived still counts as money you're owed.
- Undoing a payment keeps both entries in the history.

**Renewals.** From the maturity date you can renew a deposit. The new one starts on the old one's payment date, and the
return continues without a break. If you don't reinvest the interest, it stays as a pending payment.

**Correct or delete**

- You can rename any account or product.
- **Correcting terms** is for typing mistakes. Pending payments are worked out again, and the ones you recorded don't
  change. If one of those doesn't fit the new terms, Tego asks you to undo it, correct the terms and record it again.
- The currency and the type of product can't be corrected. Delete the product and add it again.
- **Deleting a product** makes it stop counting on every date, and can't be undone. Tego doesn't allow it if the product
  has recorded payments, was renewed, was moved to another institution or is part of a failure. It says what to undo
  first.
- **Undoing a renewal** brings the previous deposit back to how it was before you renewed it. Do it from the new deposit,
  before recording payments on it. Then you can correct the previous one, renew it again or delete it.
- An account can only be deleted once it has no products.

**Download.** In **Your data** you can download your accounts and co-owners, deposits and bonds, balances and debts,
payments, activity and your own coverage. Only the deposits and bonds file can be imported again.

**Returns.** Tego shows XIRR and TWR, after the taxes you recorded and separately for each currency. They only include
products entered with their terms.

**Shared accounts.** Add each co-owner, from your household or outside it. The account is divided in equal parts; you
can't enter other shares yet. Your net worth only counts your household's part. The account page, the calendar and the
returns still show the **whole** amounts. For someone outside your household, Tego only keeps a name.

**Exchange rates.** For guaraníes, Tego fetches the Central Bank of Paraguay's rates for the dollar, euro, real and
Argentine peso every day, unless whoever runs your installation turned that off. The latest date wins. On the same date,
the one you entered wins, so an official rate from a later day replaces yours. After a week, Tego tells you the rate is
old. If a rate is missing, Tego asks for it instead of guessing. Net worth is shown in one currency, which is set for the whole installation.

**What it doesn't do yet**

- You can't add shares, crypto, real estate or valuables.
- It shows the rules for early redemption, but doesn't work out what you'd get.
- The download doesn't include the failures you marked or the exchange rates you entered.

_Design notes: [valuation](adr/0009-valuation-model.md), [terms](adr/0019-fixed-rate-terms.md),
[payments](adr/0020-expected-cashflow-sync.md), [usual terms](adr/0021-product-term-defaults.md),
[exchange rates](adr/0022-official-exchange-rates.md), [returns](adr/0023-returns.md),
[calendar and renewals](adr/0024-income-calendar-and-rollovers.md),
[import and export](adr/0025-csv-export-and-import.md),
[issuers and corrections](adr/0031-changing-products.md), [undoing renewals](adr/0033-undoing-renewals.md)._

## 2. Coverage

Coverage answers one question: **if this institution failed today, how much would deposit insurance pay you?** Tego works
it out again each time you open the page, for each person and institution.

Every amount ends up in one of three groups:

- **Covered:** the insurance pays it.
- **Pays off your debts:** it's deducted from what you owe there. You don't receive it, but you don't lose it.
- **Not covered:** Tego says why, for example because it's above the cap or because bonds aren't covered.

**What Tego doesn't know, it doesn't guess.** If a rate, a balance or a category is missing, the product goes on a
separate list with the reason. It isn't counted as covered or as uncovered.

**Rules Tego has**

| Insurance                      | Cap                                                                                              | Covers                                     |
| ------------------------------ | ------------------------------------------------------------------------------------------------ | ------------------------------------------ |
| Paraguay: FGD                  | ₲228,300,000 per person at each institution (75 × the ₲3,044,000 minimum wage) **[unconfirmed]** | Savings, checking and time deposits        |
| Paraguay: State guarantee, BNF | No cap **[unconfirmed]**                                                                         | The same, at the Banco Nacional de Fomento |
| United States: FDIC            | US$250,000 per person, bank and ownership category **[unconfirmed]**                             | Savings, checking and time deposits        |
| United States: SIPC            | US$500,000 per person at each broker, of which up to US$250,000 in cash **[unconfirmed]**        | Securities and cash held at a broker       |

No insurance has all its rules confirmed by a person yet, so treat everything in this section as **[unconfirmed]**. Tego has no insurance on record for cooperatives, so it shows them as not covered.

**Small behaviours**

- **Accrued interest** counts toward the cap with the FGD and the FDIC **[unconfirmed]**.
- **Dollars at a Paraguayan bank** are converted to guaraníes and share the same cap **[unconfirmed]**. In a real
  failure, the rate is that of the resolution date.
- **Joint accounts** are divided equally, and each part adds to that person's other deposits **[unconfirmed]**. SIPC is different: it takes
  the joint account as a whole, with one cap **[unconfirmed]**.
- **At US banks, choose an ownership category** for each account. Without it, coverage can't be worked out.
- **Special uses:** in Paraguay, foreign-trade guarantees and judicial deposits are covered without a cap **[unconfirmed]**. You mark that on the deposit. You can also mark that you bought it from someone else, since the payment could take longer.
- **Links with the institution:** in Paraguay, its managers, directors and related parties aren't covered **[unconfirmed]**. You mark that on the account.
- **Rules have dates.** Paraguay's data starts on 1 July 2025. For earlier dates, Tego says it doesn't know.
- **Cash at home** appears as "outside institutions". No insurance reaches it.

At the end of the app's coverage page you'll find each rule, its source and whether it's confirmed.

_Design notes: [coverage](adr/0027-coverage-and-resolution.md), [insurance rules](adr/0007-insurance-scheme-rule-schema.md),
[no cap and State guarantee](adr/0017-unlimited-cap-and-state-guarantees.md)._

## 3. Your own coverage

You may have protection Tego doesn't know about, such as a private policy or a guarantee. You can add it yourself in
**Coverage → Define your own coverage**.

- It applies only to **what official insurance leaves out**. It never changes an official amount.
- You choose the limit, the percentage, the products, the dates and where it applies: whole institutions or single
  accounts.
- The limit can be **per person at each institution** or **per account**. Per account, all co-owners share one limit.
- If you have more than one, they apply in the order you added them, each to what the previous one left.
- If it doesn't cover interest, Tego assumes all the interest is in the uncovered part. That way it never shows more
  coverage than you have.
- If its limit is in another currency and the rate is missing, the money stays as not covered by it, and Tego says so.

**Correct, end or delete**

- **Correct** is for mistakes. It changes the coverage on every date.
- **End** sets the last day, which still counts. If the terms changed, end it and add another.
- **Delete** makes it stop counting on every date, as if it had never existed.

**What it doesn't do**

- Tego can't check whether the guarantor would pay. If the guarantor is the institution itself, Tego warns you that the
  protection could be lost with it.
- It doesn't close alerts, and doesn't count in your net worth if an institution fails.
- It doesn't cover debts, or what you're already owed after a failure.

_Design note: [coverage a household defines](adr/0030-user-defined-coverage.md)._

## 4. When an institution fails

### Try it first

**What if it fails?** shows what you'd get back from an institution, how and by when. It's always for today, and it
doesn't change your data. For the FGD it uses a deadline of 15 days, which can be extended by another 15
**[unconfirmed]**.

### Mark the failure

Tego doesn't find out about failures by itself. Whoever runs your installation can record an official one, or you can
mark it for your household only.

- Only the status **In resolution** counts as a failure. "Intervened" or "In liquidation" don't stop anything by
  themselves, and marking "In liquidation" later doesn't end the failure.
- If you disagree with an official failure, mark the institution as **Active** on the same date. For your household,
  yours wins.
- You can enter the exchange rate the authority set. Otherwise, Tego uses the latest one on or before that date.

From the resolution date:

- Deposits, cash and bonds stop earning interest, and later payments are **paused**. They don't count as late.
- A payment that was due earlier and never arrived is still owed to you.
- Your net worth only counts what the insurance would pay and what pays off your debts. The rest shows as "to claim" and
  counts as zero. If something is missing to work it out, your full balance still counts, and Tego says so.
- Fund units are yours, not the institution's, so they keep their value.

Nothing is lost by marking it: if you undo it, everything goes back to how it was. If you had already confirmed the amounts, undo that too.

### Confirm the amounts

Tego proposes how your money is split: what the insurance owes you, what was deducted from your debts and what's left to
claim. Compare it with what the authority tells you, correct it and confirm. **Tego never confirms by itself.**

- Your products there close, and each person in your household gets what they're owed, separately.
- Someone outside your household gets nothing in Tego, because their part isn't your money.
- You can undo it, but first you have to undo the payments you recorded.
- If you forgot a product, undo the confirmation, add the product and confirm again. Until you do, Tego works out that product with its own full cap, so it can show too much coverage.

### Record payments

- An **insurance payment** is taken from what the insurance owes you. If it's more, the rest comes off what's left to
  claim. You can't record more than you're owed in total.
- **Money recovered in the liquidation** is taken only from what's left to claim.
- If you say which product it arrived in, its balance goes up. If that product already has a **later** balance, Tego
  doesn't touch it, because it assumes the payment is included.
- What's left to claim is worth zero until you enter **how much you expect to recover**. Only that amount counts in your
  net worth.

**Payment stages are only a guide.** Authorities can announce payments in parts and change the conditions along the way.
You can note each stage and, once you've confirmed the amounts, see how much each person should receive. You can record any payment without one. For now,
each household notes its own.

### Move deposits to another institution

If another institution took over your money, there are two ways:

- **Before you confirm the amounts,** you move whole products. They keep their terms, payments and returns.
- **After,** you move what you're owed, even above the cap. It can go to a product you already have, a new savings
  account, or a new deposit with the terms of one that closed.

Small behaviours:

- The money now counts toward the **new institution's** coverage, together with what you already had there.
- The new account has the same owners, but **no ownership category**. If it's at a US bank, choose it again. Until you
  do, its coverage can't be worked out.
- Your debts only move if you choose them.
- You can undo a move until you record something on the new product or it closes.

_Design note: [recording a failure](adr/0028-institution-failures.md)._

## 5. Debts

Add what you owe in the account of the institution you owe it to: a loan, a card balance or an overdraft. Enter the
**outstanding balance**, not the installment.

- Debts are subtracted from your net worth. In a shared account, only your household's part is.
- Update the balance as you pay. Tego doesn't work out installments or interest on debts.
- You can also enter how much is **overdue**. Leave it empty if you're up to date.

**If the institution fails,** some insurance deducts what you owe before applying the cap. For example, with ₲300M in
deposits and a ₲50M loan at the same bank, ₲50M pays off the loan. Of the other ₲250M, the FGD covers ₲228.3M, and
₲21.7M is left uncovered.

- **It isn't confirmed whether the FGD deducts all your debts or only the overdue ones** **[unconfirmed]**. Tego deducts all
  of them. If deducting only the overdue ones would leave more money uncovered, it shows you both results.
- For the State guarantee at the BNF and for the FDIC, Tego deducts nothing. For SIPC, it deducts everything **[unconfirmed]**.
- Only debts at **that** institution are deducted. Those elsewhere don't change anything.
- Your debts aren't erased. You still owe whatever wasn't deducted.
- When you confirm the amounts, overdue debt is paid off first.

_Design notes: [which debts are deducted](adr/0029-debt-netting-rule.md),
[coverage](adr/0027-coverage-and-resolution.md)._

## 6. Alerts

| Alert                    | When it opens                                                              |
| ------------------------ | -------------------------------------------------------------------------- |
| Over the cap             | A person has more at an institution than the insurance cap allows          |
| Money without insurance  | It's at an institution that no insurance recorded in Tego covers           |
| A lot at one institution | More than 50% of your net worth depends on it. You can change the figure   |
| Subordinated bonds       | They're more than 10% of your net worth. You can change the figure         |
| Change of status         | The institution is no longer active: intervened, in resolution, merged…    |
| Correction               | An official status you were alerted about was a mistake. Shown for 30 days |
| A payment didn't arrive  | More than 30 days after its due date                                       |

The 50% and 10% are Tego's starting values. They aren't legal limits or recommendations. Leave a field empty to turn that
alert off.

- Alerts are checked when you open the home page or Alerts, and once a day.
- An alert closes by itself when its cause is gone. Marking it as read doesn't close it.
- If a rate or a balance is missing, the affected alerts stay open, because Tego can't tell whether they're solved.
- Your own coverage doesn't close an alert. The alert says how much it would cover.
- After a failure, "over the cap" stops for that institution, because you can no longer move the money.
- A bond at an insured bank doesn't open "money without insurance". You'll see it as not covered in Coverage.
- If your debts are as large as what you have, the percentage alerts don't appear.

**What it doesn't do.** Alerts only appear inside Tego: it doesn't send emails or messages. It also doesn't tell you when
a payment is only partial; you'll see that in the calendar.

_Design note: [coverage, exposure and alerts](adr/0027-coverage-and-resolution.md)._

## 7. Glossary

| Term                   | What it means                                                                      |
| ---------------------- | ---------------------------------------------------------------------------------- |
| **Accrued interest**   | Interest you've earned but haven't been paid yet                                   |
| **Claim**              | What you're owed after a failure, by the insurance or in the liquidation           |
| **Compounding**        | Interest is added to the principal and earns more interest                         |
| **Coupon**             | Each interest payment an investment makes to you                                   |
| **Coverage cap**       | The most the insurance pays                                                        |
| **Day count**          | How days are counted to work out interest, such as actual days over a 365-day year |
| **Debt netting**       | Deducting what you owe an institution from your deposits there                     |
| **Early redemption**   | Taking the money out before maturity                                               |
| **Household**          | You and the people whose money you track together                                  |
| **Institution**        | A bank, finance company, cooperative, broker or other place that holds your money  |
| **Liquidation**        | Selling what a failed institution had, to pay what it owed                         |
| **Net worth**          | What you own minus what you owe, in one currency                                   |
| **Ownership category** | How a US account is owned, such as single or joint. Each has its own cap           |
| **Principal**          | The money you put in, without interest                                             |
| **Resolution**         | When the authority closes an institution and starts returning the money            |
| **Secondary market**   | Buying a deposit from another person instead of from the bank                      |
| **Subordinated bond**  | A bond that is among the first to absorb losses if its issuer fails                |
| **TWR**                | An investment's return without the effect of when you put money in or took it out  |
| **XIRR**               | Your real annual return, given when you put in and received each amount            |

In the app, tap or hover over an underlined term to see what it means.

_Design notes: [returns](adr/0023-returns.md), [terms](adr/0019-fixed-rate-terms.md),
[recording a failure](adr/0028-institution-failures.md)._
