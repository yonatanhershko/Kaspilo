import AppIntents
import Foundation
import UserNotifications

// Copied into the app target by plugins/withPurchaseIntent.js (App Intents must live in the
// app itself, not in a pod). Rules: docs/spec.md "Purchase detected".

/// "Kaspilo purchase": the Shortcuts action the Apple Pay automation runs. Two setups feed it:
///  - iOS 17-26, Wallet "Transaction" trigger: Amount (`price`) = the transaction amount,
///    Merchant = the merchant. The amount is taken as a plain number (Shortcuts turns Wallet's
///    currency amount into one). Two Apple bugs on iOS 26.3 rule out the other types: as text,
///    Shortcuts' runner crashes (WFCurrencyAmountContentItem string coercion); as a currency
///    amount, Kaspilo cannot decode the message ("value for key 'amount' was of unexpected class
///    'NSNumber'"), so Shortcuts says it could not reach the app. A number has no currency: it is
///    taken as the user's currency.
///  - iOS 27 shared shortcut, "When I get a notification from Wallet": Amount text (`amount`) =
///    the notification's body (a sentence like "₪45.90 with Visa •••• 1234"), Merchant = its title.
///    The property keeps its old name so that shared shortcut keeps working.
/// Shows a reminder notification. Never adds anything, never opens the app, and the amount and
/// merchant stay on the phone.
@available(iOS 16.0, *)
struct KaspiloPurchaseIntent: AppIntent {
  static var title: LocalizedStringResource = "Kaspilo purchase"
  static var description = IntentDescription("Reminds you to add a card purchase to Kaspilo.")
  static var openAppWhenRun: Bool = false
  static var isDiscoverable: Bool = true

  @Parameter(title: "Amount")
  var price: Double?

  @Parameter(title: "Merchant")
  var merchant: String?

  @Parameter(title: "Amount text")
  var amount: String?

  static var parameterSummary: some ParameterSummary {
    Summary("Remind me to add \(\.$price) at \(\.$merchant)") {
      \.$amount
    }
  }

  func perform() async throws -> some IntentResult {
    let walletAmount = price.flatMap(KaspiloPurchaseReminder.walletAmount(fromNumber:))
    KaspiloPurchaseReminder.noteInput(price: price, amount: amount, merchant: merchant)
    if let request = KaspiloPurchaseReminder.request(price: walletAmount, amount: amount, merchant: merchant) {
      try? await UNUserNotificationCenter.current().add(request)
    }
    return .result()
  }
}

enum KaspiloPurchaseReminder {
  /// Written by the app (KaspiloPurchaseModule.setState) on every open.
  static let stateKey = "kaspilo.purchase.state"
  /// Read by the app's setup screen: the automation has run at least once.
  static let lastKey = "kaspilo.purchase.lastDetectedAt"
  /// Which inputs the last run got ("price=1 merchant=0 text=0"), never their values.
  /// Lets a phone log or container copy show what Wallet handed over.
  static let lastInputKey = "kaspilo.purchase.lastInput"

  static func noteInput(price: Double?, amount: String?, merchant: String?) {
    func has(_ text: String?) -> Int { (text?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? true) ? 0 : 1 }
    UserDefaults.standard.set("price=\(price == nil ? 0 : 1) merchant=\(has(merchant)) text=\(has(amount))", forKey: lastInputKey)
  }

  struct Texts: Decodable {
    let title: String
    let withAmount: String
    let merchantOnly: String
    /// Optional: a state written by an older app version has none (the generic text then).
    let amountOnly: String?
    let genericTitle: String
    let genericBody: String
  }

  struct State: Decodable {
    /// Switch on, signed in and access active when the app last synced.
    let enabled: Bool
    /// Access end in ms since 1970, or nil when it never ends.
    let accessUntil: Double?
    let currency: String
    let texts: Texts
  }

  /// The Wallet transaction amount, as Shortcuts hands it over (no text in between).
  struct WalletAmount {
    let value: Decimal
    let currencyCode: String
  }

  /// The number Shortcuts hands over, as a Decimal read from its shortest exact text ("45.9"),
  /// so no floating-point math touches the amount. No currency: the user's currency applies.
  static func walletAmount(fromNumber value: Double) -> WalletAmount? {
    guard value.isFinite, let decimal = Decimal(string: String(value), locale: Locale(identifier: "en_US_POSIX")) else { return nil }
    return WalletAmount(value: decimal, currencyCode: "")
  }

  static func request(price: WalletAmount? = nil, amount: String?, merchant: String?, now: Date = Date()) -> UNNotificationRequest? {
    let walletMerchant = merchant.map(cleanMerchant).flatMap { $0.isEmpty ? nil : $0 }
    let reading: Reading = price.map { Reading.purchase(fromWallet($0), walletMerchant) } ?? read(amount: amount, merchant: merchant)
    // A Wallet notification with no amount in it (card added, pass, offer) is not a purchase.
    if case .notAPurchase = reading { return nil }

    let defaults = UserDefaults.standard
    let nowMs = now.timeIntervalSince1970 * 1000
    defaults.set(nowMs, forKey: lastKey)
    guard
      let raw = defaults.string(forKey: stateKey),
      let data = raw.data(using: .utf8),
      let state = try? JSONDecoder().decode(State.self, from: data),
      state.enabled
    else { return nil }
    // Access ended since the last open: the app is locked, so no reminder.
    if let until = state.accessUntil, until <= nowMs { return nil }

    guard case let .purchase(parsed, name) = reading else { return nil }
    // A refund is not a purchase.
    if parsed?.refund == true { return nil }

    let content = UNMutableNotificationContent()
    content.sound = .default
    var info: [String: Any] = ["kind": "purchase"]
    // An amount with no currency (the Wallet number, a bare number) is in the user's currency.
    if let parsed, let name, (parsed.currency ?? state.currency) == state.currency {
      content.title = state.texts.title
      content.body = fill(state.texts.withAmount, amount: display(parsed.minor, currency: state.currency), merchant: name)
      info["amountMinor"] = parsed.minor
      info["currency"] = state.currency
      info["merchant"] = name
    } else if parsed != nil, let name {
      // Another currency: no conversion, so the amount stays empty.
      content.title = state.texts.title
      content.body = fill(state.texts.merchantOnly, amount: "", merchant: name)
      info["merchant"] = name
    } else if let parsed, parsed.currency == nil || parsed.currency == state.currency,
              let template = state.texts.amountOnly, !template.isEmpty {
      // No merchant name (the bank sent Wallet none): the amount alone.
      content.title = state.texts.title
      content.body = fill(template, amount: display(parsed.minor, currency: state.currency), merchant: "")
      info["amountMinor"] = parsed.minor
      info["currency"] = state.currency
    } else {
      content.title = state.texts.genericTitle
      content.body = state.texts.genericBody
    }
    content.userInfo = info
    return UNNotificationRequest(identifier: "kaspilo.purchase.\(UUID().uuidString)", content: content, trigger: nil)
  }

  enum Reading {
    case purchase(Amount?, String?)
    case notAPurchase
  }

  /// Decimal to minor units, rounded half-up to 2 places, never through Double.
  /// Nil (the generic reminder) for zero or an amount too big to be a card purchase.
  static func fromWallet(_ wallet: WalletAmount) -> Amount? {
    let refund = wallet.value < 0
    var scaled = (refund ? -wallet.value : wallet.value) * 100
    var rounded = Decimal()
    NSDecimalRound(&rounded, &scaled, 0, .plain)
    guard rounded > 0, rounded < 100_000_000_000 else { return nil }
    let minor = NSDecimalNumber(decimal: rounded).intValue
    let code = wallet.currencyCode.trimmingCharacters(in: .whitespaces).uppercased()
    return Amount(minor: minor, currency: code.isEmpty ? nil : code, refund: refund)
  }

  /// What the shortcut handed over. Same rules as Android (PurchaseReminder.kt).
  static func read(amount: String?, merchant: String?) -> Reading {
    let amountText = amount?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    let titleText = merchant?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    let name = merchant.map(cleanMerchant).flatMap { $0.isEmpty ? nil : $0 }

    // Nothing at all (the shortcut run by hand with ▶): the generic reminder, so the user sees it works.
    if amountText.isEmpty { return .purchase(nil, name) }
    // A bare number from the Transaction trigger ("45.90"): read it whole.
    if isBareNumber(amountText) { return .purchase(parseAmount(amountText), name) }
    // A sentence (a notification body): only an amount with a currency sign counts, so card digits never do.
    if let found = findAmount(amountText) { return .purchase(found, name) }
    // The amount sits in the title instead: no merchant to name, so the generic reminder.
    if findAmount(titleText) != nil { return .purchase(nil, nil) }
    return .notAPurchase
  }

  private static let marks: Set<Character> = ["\u{200E}", "\u{200F}", "\u{202A}", "\u{202B}", "\u{202C}", "\u{202D}", "\u{202E}", "\u{00A0}", "\u{202F}"]

  static func isBareNumber(_ text: String) -> Bool {
    let s = text.filter { !marks.contains($0) && !$0.isWhitespace }
    return !s.isEmpty && s.allSatisfy { ("0"..."9").contains($0) || $0 == "," || $0 == "." || $0 == "-" || $0 == "\u{2212}" }
      && s.contains(where: { ("0"..."9").contains($0) })
  }

  private static let signs = "₪|\\$|€|£|ILS|NIS|USD|EUR|GBP|ש\"ח|ש״ח"
  private static let amountPattern = try! NSRegularExpression(
    // A minus only counts when it touches the amount ("-₪20"), not a dash in the sentence.
    pattern: "(?:[-−]?(?:\(signs))\\s?[-−]?\\d[\\d.,]*)|(?:[-−]?\\d[\\d.,]*\\s?(?:\(signs)))",
    options: [.caseInsensitive]
  )

  /// The first amount with a currency sign in a sentence.
  static func findAmount(_ sentence: String) -> Amount? {
    let clean = String(sentence.map { marks.contains($0) ? " " : $0 })
    let ns = clean as NSString
    guard let match = amountPattern.firstMatch(in: clean, range: NSRange(location: 0, length: ns.length)) else { return nil }
    guard let parsed = parseAmount(ns.substring(with: match.range)) else { return nil }
    // Letters stuck to the sign belong to it: "CA$12" is not US dollars.
    var start = match.range.location
    while start > 0, match.range.location - start < 3,
          let scalar = UnicodeScalar(ns.character(at: start - 1)), CharacterSet.letters.contains(scalar) {
      start -= 1
    }
    let withPrefix = ns.substring(with: NSRange(location: start, length: match.range.location + match.range.length - start))
    return Amount(minor: parsed.minor, currency: currency(in: withPrefix), refund: parsed.refund)
  }

  // ---- amount ----------------------------------------------------------------

  struct Amount {
    let minor: Int
    let currency: String?
    let refund: Bool
  }

  /// "₪45.90", "45,90 ₪", "$1,234.56", "ILS 12" -> minor units, without floating point.
  static func parseAmount(_ text: String) -> Amount? {
    let s = String(text.filter { !marks.contains($0) })
    let refund = s.contains("-") || s.contains("\u{2212}")
    var kept = s.filter { ("0"..."9").contains($0) || $0 == "," || $0 == "." }
    while kept.last == "," || kept.last == "." { kept.removeLast() }
    guard kept.contains(where: { ("0"..."9").contains($0) }) else { return nil }

    var whole = kept
    var fraction = ""
    if let last = kept.lastIndex(where: { $0 == "," || $0 == "." }) {
      let after = String(kept[kept.index(after: last)...])
      if after.count == 1 || after.count == 2 {
        whole = String(kept[..<last])
        fraction = after
      } else if after.count != 3 {
        return nil
      }
    }
    whole = whole.filter { ("0"..."9").contains($0) }
    if whole.isEmpty { whole = "0" }
    guard whole.count <= 9, fraction.allSatisfy({ ("0"..."9").contains($0) }) else { return nil }
    while fraction.count < 2 { fraction += "0" }
    guard let w = Int(whole), let f = Int(fraction) else { return nil }
    let minor = w * 100 + f
    guard minor > 0 else { return nil }
    return Amount(minor: minor, currency: currency(in: s), refund: refund)
  }

  static func currency(in text: String) -> String? {
    let upper = text.uppercased()
    if upper.contains("₪") || upper.contains("ILS") || upper.contains("NIS") || text.contains("ש״ח") || text.contains("ש\"ח") {
      return "ILS"
    }
    if upper.contains("€") || upper.contains("EUR") { return "EUR" }
    if upper.contains("£") || upper.contains("GBP") { return "GBP" }
    if upper.contains("USD") { return "USD" }
    // "$" alone is US dollars; "CA$", "A$", "HK$"... are not.
    if let range = upper.range(of: "$") {
      if range.lowerBound == upper.startIndex { return "USD" }
      let before = upper[upper.index(before: range.lowerBound)]
      return before.isLetter ? "OTHER" : "USD"
    }
    if let match = upper.range(of: "[A-Z]{3}", options: .regularExpression) { return String(upper[match]) }
    return nil
  }

  /// Same as the app's formatMoney: "₪ 1,850", "$ 12.50" or "€ 9", kept left-to-right in Hebrew text.
  static func display(_ minor: Int, currency: String?) -> String {
    let symbol = currency == "USD" ? "$" : currency == "EUR" ? "€" : "₪"
    let digits = String(minor / 100)
    var grouped = ""
    for (index, char) in digits.enumerated() {
      if index > 0 && (digits.count - index) % 3 == 0 { grouped += "," }
      grouped.append(char)
    }
    let cents = minor % 100
    let amount = cents == 0 ? grouped : "\(grouped).\(cents < 10 ? "0" : "")\(cents)"
    return "\u{200E}\(symbol) \(amount)\u{200E}"
  }

  static func cleanMerchant(_ text: String) -> String {
    let noControls = text.unicodeScalars.map { CharacterSet.controlCharacters.contains($0) ? " " : String($0) }.joined()
    let collapsed = noControls.split(whereSeparator: { $0.isWhitespace }).joined(separator: " ")
    return String(collapsed.prefix(100))
  }

  static func fill(_ template: String, amount: String, merchant: String) -> String {
    template.replacingOccurrences(of: "{{amount}}", with: amount).replacingOccurrences(of: "{{merchant}}", with: merchant)
  }
}
