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
// The intent value type builds from Decimal + code the way Shortcuts hands it over.
if #available(macOS 13.0, *) {
  let p = IntentCurrencyAmount(amount: Decimal(string: "18.50")!, currencyCode: "ILS")
  let m = R.fromWallet(R.WalletAmount(value: p.amount, currencyCode: p.currencyCode))
  check("IntentCurrencyAmount 18.50 ILS -> 1850", m?.minor == 1850 && m?.currency == "ILS")
}
// The text path (iOS 27 shared shortcut) is unchanged.
if case let .purchase(t, n) = R.read(amount: "₪45.90 with Visa •••• 1234", merchant: "Shufersal") {
  check("text path still reads ₪45.90", t?.minor == 4590 && t?.currency == "ILS" && n == "Shufersal")
} else { check("text path still reads ₪45.90", false) }
print(fails == 0 ? "ALL PASS" : "\(fails) FAILED"); exit(fails == 0 ? 0 : 1)
