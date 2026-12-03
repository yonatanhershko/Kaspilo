// Tests for the iPhone purchase reminder (KaspiloPurchaseIntent.swift), run on the Mac:
//   cd apps/mobile/modules/kaspilo-purchase && xcrun swiftc -o /tmp/kp-test ios-app/KaspiloPurchaseIntent.swift ios-tests/main.swift && /tmp/kp-test
import Foundation
import AppIntents
var fails = 0
func check(_ name: String, _ ok: Bool) { print(ok ? "PASS" : "FAIL", name); if !ok { fails += 1 } }
typealias R = KaspiloPurchaseReminder
func w(_ s: String, _ c: String) -> R.WalletAmount { R.WalletAmount(value: Decimal(string: s)!, currencyCode: c) }
let a = R.fromWallet(w("45.90", "ILS"))
check("45.90 ILS -> 4590 ILS", a?.minor == 4590 && a?.currency == "ILS" && a?.refund == false)
check("0.1+0.2 style decimal exact: 0.30 -> 30", R.fromWallet(w("0.30", "usd"))?.minor == 30 && R.fromWallet(w("0.30", "usd"))?.currency == "USD")
check("3 decimals round half-up 1.005 -> 101", R.fromWallet(w("1.005", "EUR"))?.minor == 101)
check("whole 1234 -> 123400", R.fromWallet(w("1234", "ILS"))?.minor == 123400)
check("negative is refund", R.fromWallet(w("-20", "ILS"))?.refund == true)
check("zero -> nil", R.fromWallet(w("0", "ILS")) == nil)
check("empty code -> nil currency", R.fromWallet(w("5", " "))?.currency == nil)
check("huge -> nil", R.fromWallet(w("99999999999", "ILS")) == nil)
// The Wallet amount arrives as a plain number (Double): read exactly, no float drift.
func n(_ d: Double) -> R.Amount? { R.walletAmount(fromNumber: d).flatMap(R.fromWallet) }
check("number 45.9 -> 4590, no currency", n(45.9)?.minor == 4590 && n(45.9)?.currency == nil)
check("number 0.1+0.2 -> 30 (rounded to agorot)", n(0.1 + 0.2)?.minor == 30)
check("number 18.5 -> 1850", n(18.5)?.minor == 1850)
check("number 1234 -> 123400", n(1234)?.minor == 123400)
check("number 2.675 -> 268", n(2.675)?.minor == 268)
check("number -20 is refund", n(-20)?.refund == true)
check("number 0 -> nil", n(0) == nil)
check("number 1e-5 -> nil", n(0.00001) == nil)
check("number 1e16 -> nil", n(1e16) == nil)
check("NaN / infinity -> nil", R.walletAmount(fromNumber: .nan) == nil && R.walletAmount(fromNumber: .infinity) == nil)
// The reminder: a number with no currency shows in the user's currency.
let texts = #"{"title":"Purchase detected","withAmount":"{{amount}} at {{merchant}}. Add it?","merchantOnly":"Purchase at {{merchant}}. Add it?","amountOnly":"A purchase of {{amount}}. Add it?","genericTitle":"G","genericBody":"GB"}"#
func setState(_ cur: String) { UserDefaults.standard.set(#"{"enabled":true,"accessUntil":null,"currency":"\#(cur)","texts":\#(texts)}"#, forKey: R.stateKey) }
setState("ILS")
let r1 = R.request(price: R.walletAmount(fromNumber: 45.9), amount: nil, merchant: "Shufersal")
check("reminder: 45.9 at Shufersal in ILS", r1?.content.userInfo["amountMinor"] as? Int == 4590 && r1?.content.userInfo["currency"] as? String == "ILS" && r1?.content.body.contains("45.90") == true && r1?.content.body.contains("₪") == true && r1?.content.body.contains("Shufersal") == true)
setState("USD")
let r2 = R.request(price: R.walletAmount(fromNumber: 12.5), amount: nil, merchant: "Amazon")
check("reminder: user in USD -> $ 12.50", r2?.content.userInfo["currency"] as? String == "USD" && r2?.content.body.contains("$") == true)
let r3 = R.request(price: nil, amount: "€9.00 with Visa", merchant: "Shop")
check("reminder: text in EUR for a USD user -> merchant only", r3?.content.userInfo["amountMinor"] == nil && r3?.content.body == "Purchase at Shop. Add it?")
let r4 = R.request(price: R.walletAmount(fromNumber: -20), amount: nil, merchant: "Shop")
check("reminder: refund -> none", r4 == nil)
let r5 = R.request(price: nil, amount: nil, merchant: nil)
check("reminder: run by hand -> generic", r5?.content.title == "G")
// Wallet sent the amount but no merchant (incomplete transaction, owner's iPhone 2026-12-01).
setState("ILS")
let r6 = R.request(price: R.walletAmount(fromNumber: 45.9), amount: nil, merchant: nil)
check("reminder: amount, no merchant -> amount only", r6?.content.title == "Purchase detected" && r6?.content.body.hasPrefix("A purchase of ") == true && r6?.content.body.contains("₪ 45.90") == true && r6?.content.userInfo["amountMinor"] as? Int == 4590 && r6?.content.userInfo["merchant"] == nil)
let r7 = R.request(price: R.walletAmount(fromNumber: 45.9), amount: nil, merchant: "   ")
check("reminder: blank merchant -> amount only", r7?.content.body.contains("₪ 45.90") == true && r7?.content.userInfo["merchant"] == nil)
let r8 = R.request(price: nil, amount: "€9.00 with Visa", merchant: nil)
check("reminder: foreign amount, no merchant -> generic", r8?.content.title == "G")
// A state from an older app version has no amountOnly text: the generic reminder.
UserDefaults.standard.set(#"{"enabled":true,"accessUntil":null,"currency":"ILS","texts":{"title":"T","withAmount":"w","merchantOnly":"m","genericTitle":"G","genericBody":"GB"}}"#, forKey: R.stateKey)
check("reminder: old state, amount only -> generic", R.request(price: R.walletAmount(fromNumber: 45.9), amount: nil, merchant: nil)?.content.title == "G")
R.noteInput(price: 45.9, amount: nil, merchant: "")
check("input flags: price only", UserDefaults.standard.string(forKey: R.lastInputKey) == "price=1 merchant=0 text=0")
UserDefaults.standard.removeObject(forKey: R.stateKey)
// The text path (iOS 27 shared shortcut) is unchanged.
if case let .purchase(t, n) = R.read(amount: "₪45.90 with Visa •••• 1234", merchant: "Shufersal") {
  check("text path still reads ₪45.90", t?.minor == 4590 && t?.currency == "ILS" && n == "Shufersal")
} else { check("text path still reads ₪45.90", false) }
print(fails == 0 ? "ALL PASS" : "\(fails) FAILED"); exit(fails == 0 ? 0 : 1)
