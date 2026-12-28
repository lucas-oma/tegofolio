# How Tego works

_[Versión en español](how-it-works.es.md)_

This guide is for people who use Tego. It explains what Tego does with what you enter, what it doesn't do, and the
small behaviours that can surprise you.

1. [Accounts and deposits](#1-accounts-and-deposits)
2. [Investments and property](#2-investments-and-property)
3. [Net worth and performance](#3-net-worth-and-performance)
4. [Planning](#4-planning)
5. [Coverage](#5-coverage)
6. [Your own coverage](#6-your-own-coverage)
7. [When an institution fails](#7-when-an-institution-fails)
8. [Debts](#8-debts)
9. [Alerts](#9-alerts)
10. [Your data](#10-your-data)
11. [Glossary](#11-glossary)

**Before you start**

- Tego shows data and does the math. It doesn't give investment advice or tell you where to move your money.
- Tego doesn't connect to your bank or broker. It only knows what you enter or import, plus exchange rates and, if
  they're turned on, prices.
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
savings, bonds, shares, funds, crypto or debts. A house or a car doesn't go in an account: see
[property and valuables](#property-and-valuables).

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
  has recorded payments or entries, was renewed, was moved to another institution or is part of a failure. It says what to undo
  first.
- **Undoing a renewal** brings the previous deposit back to how it was before you renewed it. Do it from the new deposit,
  before recording payments on it. Then you can correct the previous one, renew it again or delete it.
- An account can only be deleted once it has no products.

**Returns.** Tego shows XIRR and TWR for products entered with their terms, after the taxes you recorded. They're separate
for each currency, and also together in your household's currency, with what you gained or lost through the exchange rate.

**Shared accounts.** Add each co-owner, from your household or outside it. The account is divided in equal parts; you
can't enter other shares yet. Your net worth only counts your household's part, and so do Income and Performance. The pages of the account and its products, the calendar, and the
XIRR and TWR still show the **whole** amounts. For someone outside your household, Tego only keeps a name.

**Exchange rates.** For guaraníes, Tego fetches the Central Bank of Paraguay's rates for the dollar, euro, real and
Argentine peso every day, unless whoever runs your installation turned that off. The latest date wins. On the same date,
the one you entered wins, so an official rate from a later day replaces yours. After a week, Tego tells you the rate is
old. If a rate is missing, Tego asks for it instead of guessing. Net worth is shown in one currency, which is set for the whole installation.
You can also enter a rate for a past date, in **Net worth over time**.

**What it doesn't do yet**

- It shows the rules for early redemption, but doesn't work out what you'd get.
- Savings accounts and other products with only a balance can't be closed. Enter a balance of zero instead.

_Design notes: [valuation](adr/0009-valuation-model.md), [terms](adr/0019-fixed-rate-terms.md),
[payments](adr/0020-expected-cashflow-sync.md), [usual terms](adr/0021-product-term-defaults.md),
[exchange rates](adr/0022-official-exchange-rates.md), [returns](adr/0023-returns.md),
[calendar and renewals](adr/0024-income-calendar-and-rollovers.md),
[issuers and corrections](adr/0031-changing-products.md), [undoing renewals](adr/0033-undoing-renewals.md)._

## 2. Investments and property

### Shares, funds and crypto

Open the account where you keep them and choose **In units**. You enter how many you have and since when. What they cost
and today's price are optional, but without the price Tego doesn't know their value, and without the cost it can't work
out the gain.

There are two ways to keep them up to date, and you choose for each investment:

|                    | Only how many you have               | Every entry                               |
| ------------------ | ------------------------------------ | ----------------------------------------- |
| What you enter     | The number of units, when it changes | Purchases, sales, dividends, fees, splits |
| Gain               | Only if you say what you paid        | Yes, also on what you sold                |
| Going to the other | Record an entry whenever you want    | Undo every entry first                    |

- A sale can't be larger than what you had on that date. Entries can't be dated before the day the investment starts.
- **Fees** go apart from the total. They raise what a purchase cost and lower what a sale gave you.
- **A split** changes how many units you have, not what they're worth. Enter how many new units you got for each one: 2 if
  each share became 2.
- When you record an entry, you can say which product the money came from or went to. Its balance then changes, unless it
  already has a **later** one. If you don't say, no balance changes.
- To fix an entry, undo it and record it again. Both stay in the history. Tego doesn't undo it if a later sale needs those
  units, or if the money it brought in was already used.

**How the gain is worked out.** Tego uses the **average cost** of your units, fees included. Example: you buy 10 at $100
and 10 at $120, so each cost you $110 on average. If you sell 5 at $130, you gain $100, and the 15 you have left cost
$1,650. It's information, not a tax calculation: your country may ask for another method.

### Prices

- You can type a price for any date. Tego uses the latest one up to each day, and always shows its date. After 30 days it
  marks it as old.
- Without any price, the investment has no value. Tego says so instead of counting zero.
- **Automatic prices** are off unless whoever runs your installation turns them on. Then you can search for each
  investment, choose its symbol, and Tego looks up the previous day's closing price once a day.
- If you type a price for a date, yours wins over the automatic one.
- The symbol has to be quoted in the investment's currency. Some exchanges quote in hundredths, such as pence. Tego
  doesn't accept those.
- The price service gets what you search for and the symbols you choose, never who holds them or how much.
- The service limits requests per day, so with many investments some prices can be a few days old.
- If the price of a share or fund at least doubles or halves from one day to the next, Tego asks if there was a split. It never records it by itself.
- There's no automatic price for Paraguayan shares and funds. You type those.

### Property and valuables

A house, a car or jewelry goes under **Property and valuables**, on the home page. You say what it's worth and since when,
and update it whenever you like. Tego doesn't estimate its price.

- Enter the full value. If you bought it with a loan, add the loan as a [debt](#8-debts).
- It counts in your net worth, but not in coverage: no deposit insurance reaches it.
- It can have several owners, in equal parts, like an account.
- If you sell it, choose **I sold it**. It stops counting from that day, and what it was worth before stays in the
  history. **Deleting it** removes it from every date.

_Design notes: [investments and property](adr/0037-investments-and-dashboard.md),
[automatic prices](adr/0038-automatic-prices.md)._

## 3. Net worth and performance

Under your net worth, the home page links to these four pages. All of them count only your household's part.

### See how it changed

What you had at the end of each month, for one or five years, at that moment's values and exchange rates.

- It includes money you added or took out, not just what you earned.
- If the exchange rate of a month is missing, that month has no total. You can enter it on the same page.
- Hollow points are months where something is missing or the exchange rate is more than a month old. The list below says
  what.
- If you correct something from the past, the past months change too.

### See how it's divided

What you own by type, currency, country, institution or insurance. Debts are shown apart.

- **Country** is that of the institution that owes you the money. For a share, a fund, a house or a valuable, choose it on
  its page. Otherwise it appears as "No country".
- **Insurance** shows how much is covered, how much isn't and how much can't be known.

### See income

The interest and dividends you received, by month and year, and the interest you expect in the next 12 months.

- Each currency goes separately, and tax withheld is already taken off.
- Interest from savings accounts isn't shown, because you only enter their balance.
- Tego doesn't guess future dividends.

### See performance

**What earned you the most,** by product, account or type, over 12 months, this year or from the start. It includes
interest, dividends, price changes and the effect of the exchange rate. What can't be worked out is named, with the
reason.

**Comparisons.** Tego takes the money you put in and took out, on the same dates, and works out what you'd have if it had
grown like inflation, or like one of your own investments. A yearly rate only appears after a year. It's what happened,
not what will happen.

- Inflation comes from official figures for the guaraní and the US dollar. The page says their source and their last
  month. If they're more than three months old, Tego doesn't use them.

**How much they go up and down.** For investments with prices, Tego shows the volatility and the largest fall. It takes at
least 60 prices over about three months, without long gaps. The Sharpe ratio needs a year of prices and a risk-free rate,
which you enter and isn't saved.

**What it doesn't include:** property, valuables, and products with only a balance.

_Design note: [investments and dashboard](adr/0037-investments-and-dashboard.md)._

## 4. Planning

Six pages that look ahead. The home page links to the projection, retirement and your goals, and the others open from
there.

**In all of them**

- They're estimates, not promises or advice. **You decide what to assume,** and Tego never suggests a rate. At most, it shows
  official inflation, or the average rate your own deposits pay.
- A percentage or amount you leave empty counts as zero.
- They use today's exchange rates for every date and don't take off taxes.
- **"In today's money"** means without the effect of rising prices. With 4% inflation a year, 148 in ten years buys what 100
  buys today.

### See your projection

What you could have in 1 to 30 years, month by month, if you save an amount each month and your money earns what you assume.

- Deposits and bonds with terms pay on their real dates. What you're paid then earns the return you assumed. Tego doesn't
  assume that you renew them.
- The return applies to everything else: savings, cash, shares, funds and crypto. If you have different things, enter an
  average.
- Property changes with its own percentage, which can be negative.
- Debts, and what a failed institution owes you, stay as they are.
- What you type never leaves your device and isn't saved.

### If you renew your deposits

What you'd have if you renewed your deposits and bonds again and again. You choose the rate, how many months each renewal
lasts, and whether you reinvest the interest or collect it.

- Until it matures, each deposit keeps the rate it already has.
- The new rate is the same for every renewal. You can enter a different one for each currency.
- If you leave the length empty, each renewal lasts a year.
- What you type isn't saved here either. This page opens from the projection and from the payment calendar.

### Goals

Something you save for, such as a house: how much, by when, and which accounts count.

- You choose what percentage of each account counts. Between all your goals, an account can't pass 100%, so the same money
  never counts twice.
- Tego divides what's missing by the months left. If you add a yearly return, the monthly amount also counts what your money
  would earn.
- Debts aren't taken off, and money at a failed institution doesn't count.
- Goals are saved. Deleting one doesn't change your accounts.

### Work out your retirement

How much money would cover your spending without working, and when you could get there.

You enter what you'd spend a year in today's money, other income such as a pension, and what part of your money you'd take
out each year. For example, if you'd spend 100 a year and take out 5% of your money, you need 2,000. With a pension of 40 a
year, you need 1,200.

- It looks up to 50 years ahead.
- Property and valuables don't count, because you don't spend them. Debts are taken off.
- **Getting to that amount doesn't mean the money lasts for life.** That's what the simulator looks at.
- What you type never leaves your device and isn't saved.

### Simulate good and bad years

The simulator tries your plan in 1,000 possible futures, each with its own good and bad years, and says in how many the money
lasts until the year you choose.

- **How much the return varies** is how far a normal year is from the average. With an average of 8% that varies by 12%,
  about two out of three years return between −4% and 20%.
- The **bad case** is the one only 1 in 10 futures falls below. The **good case**, the one only 1 in 10 goes above.
- Deposits with terms pay what was agreed. Only the rest has good and bad years.
- Each year is random on its own, so it doesn't imitate long crises. Real years can be worse.
- A pension that starts after you stop working can't be entered yet.
- The plan is saved in your household. The result isn't: Tego works it out again each time, with the money you have that day.

### Contribution limits

Some retirement accounts have a maximum you can put in each year. You mark the account, write down what you put in, and see
how much you have left or how much you went over.

- For now, there are only limits for the United States: IRAs, and 401(k) and 403(b) plans, for 2026 and 2027.
  **[unconfirmed]**
- Accounts that share a limit are added up together, such as a traditional and a Roth IRA. Each person has their own limit.
- Some limits are higher from a certain age. The birth year is optional, and Tego uses it only for that.
- Writing down a contribution doesn't change the account's balance.
- What your employer adds isn't counted, and your limit may be lower depending on your income. Tego doesn't work that out.

_Design note: [planning](adr/0041-planning.md)._

## 5. Coverage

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
- **Investments:** shares, funds and other securities at a US broker count toward the SIPC cap at their latest price. The SIPC steps in
  if the broker fails and your securities are missing. No insurance covers a fall in price. In Paraguay, neither shares nor funds are covered **[unconfirmed]**.
- **An investment without a price** goes on the list of what can't be worked out.
- **Cash at home** appears as "outside institutions". No insurance reaches it.

At the end of the app's coverage page you'll find each rule, its source and whether it's confirmed.

_Design notes: [coverage](adr/0027-coverage-and-resolution.md), [insurance rules](adr/0007-insurance-scheme-rule-schema.md),
[no cap and State guarantee](adr/0017-unlimited-cap-and-state-guarantees.md)._

## 6. Your own coverage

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

## 7. When an institution fails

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
- Shares, funds and crypto are yours, not the institution's, so they keep their value.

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

## 8. Debts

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

## 9. Alerts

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
- Investments you keep at a broker count toward "a lot at one institution", for that broker.
- A bond at an insured bank doesn't open "money without insurance". You'll see it as not covered in Coverage.
- If your debts are as large as what you have, the percentage alerts don't appear.

**What it doesn't do.** Alerts only appear inside Tego: it doesn't send emails or messages. It also doesn't tell you when
a payment is only partial; you'll see that in the calendar.

_Design note: [coverage, exposure and alerts](adr/0027-coverage-and-resolution.md)._

## 10. Your data

What you enter is yours. **Your data** has everything to take it out, bring it in or connect it to something else.

### Download files

There are six CSV files, which open in any spreadsheet: deposits and bonds with their terms, balances and debts (with
units of investments and the value of property), expected payments, activity, accounts and owners, and your own coverage.

### Import files

- **Tego's own deposits file** can be filled in and imported again.
- **The CSV file of your bank or broker** works too. It can have deposits and bonds, the investments you hold today, or
  purchases, sales and dividends. You say what each column is, Tego suggests what it recognizes, and you review every row
  before importing.

Small behaviours:

- Create the account first. For purchases and sales, the investment has to be in Tego already.
- What's already there is skipped, so you can import the same file twice.
- If a date or a number can be read in two ways, Tego asks.
- You can save what each column is as a **template** for next time. Tego never keeps the file.
- Up to 500 rows per file. It doesn't read PDF or Excel files, or statements of savings accounts.

### Full copy

One file with everything in a household: accounts, products, history, own coverage, failures you marked, prices and
exchange rates you typed, goals, your retirement plan, contributions, and settings. Use it as a backup, or to move to another Tego installation.

- **Keep it somewhere safe.** It has names and amounts, and it isn't encrypted. It has no emails, passwords or keys.
- It doesn't have automatic prices or official exchange rates. Each installation gets its own.
- Which alerts you had read isn't kept either.
- Loading it always creates a **new household**. It never changes the ones you have.
- If the file is damaged or was changed, or the installation doesn't have a bank or country you use, Tego says so and loads
  nothing.
- The other people in your household stay as names, without access.

### Your households

Each household has its own accounts and history. You can have up to 5, besides the example. Signing in opens the last one you
used.

- For now, a second household can only be created by loading a full copy.
- **Deleting a household** deletes everything in it and can't be undone. Only its owner can, with its name and their
  password. Tego offers you a copy first. You can't delete the only one you have.

### Keys for other programs

A key lets a spreadsheet or program of yours use your data without your password.

- It opens only one household: the one you have open when you create it.
- It **only reads**, unless you choose otherwise. A key that also writes can record balances, prices and investment
  entries. No key can delete anything, create other keys or download the full copy.
- It's shown only once, when you create it. Anyone who has it can use your data, so don't share it.
- It expires in 30 days, 90 days or a year. If you delete it, it stops working right away.
- You can have up to 10, and each one can make 120 requests per minute.

_Design notes: [import and export](adr/0025-csv-export-and-import.md), [import any CSV](adr/0039-import-any-csv.md),
[keys, households and full copy](adr/0040-api-keys-and-full-copy.md)._

## 11. Glossary

| Term                      | What it means                                                                      |
| ------------------------- | ---------------------------------------------------------------------------------- |
| **Accrued interest**      | Interest you've earned but haven't been paid yet                                   |
| **Average cost**          | What you paid on average for each unit you still have, fees included               |
| **Claim**                 | What you're owed after a failure, by the insurance or in the liquidation           |
| **Compounding**           | Interest is added to the principal and earns more interest                         |
| **Contribution limit**    | The most you can put in some accounts each year                                    |
| **Coupon**                | Each interest payment an investment makes to you                                   |
| **Coverage cap**          | The most the insurance pays                                                        |
| **Day count**             | How days are counted to work out interest, such as actual days over a 365-day year |
| **Debt netting**          | Deducting what you owe an institution from your deposits there                     |
| **Early redemption**      | Taking the money out before maturity                                               |
| **Gain not sold yet**     | What your units are worth today minus what they cost you                           |
| **Gain on what you sold** | What a sale gave you minus what those units cost you                               |
| **Household**             | You and the people whose money you track together                                  |
| **In today's money**      | An amount in the future, without the effect of rising prices                       |
| **Inflation**             | How much prices rise. If your money grows less, it buys less than before           |
| **Institution**           | A bank, finance company, cooperative, broker or other place that holds your money  |
| **Largest fall**          | The most it dropped from a high point to the lowest point after it                 |
| **Liquidation**           | Selling what a failed institution had, to pay what it owed                         |
| **Net worth**             | What you own minus what you owe, in one currency                                   |
| **Ownership category**    | How a US account is owned, such as single or joint. Each has its own cap           |
| **Principal**             | The money you put in, without interest                                             |
| **Resolution**            | When the authority closes an institution and starts returning the money            |
| **Secondary market**      | Buying a deposit from another person instead of from the bank                      |
| **Sharpe ratio**          | How much something returned above a risk-free rate, for each point of volatility   |
| **Split**                 | Each share becomes several, or several become one. The total value doesn't change  |
| **Subordinated bond**     | A bond that is among the first to absorb losses if its issuer fails                |
| **TWR**                   | An investment's return without the effect of when you put money in or took it out  |
| **Volatility**            | How much a price moves in a typical year, up or down                               |
| **XIRR**                  | Your real annual return, given when you put in and received each amount            |

In the app, tap or hover over an underlined term to see what it means.

_Design notes: [returns](adr/0023-returns.md), [terms](adr/0019-fixed-rate-terms.md),
[recording a failure](adr/0028-institution-failures.md)._
