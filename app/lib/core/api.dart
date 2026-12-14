import 'dart:convert';
import 'dart:math';

import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

import 'operators.dart';

/// Adresse de l'API : `flutter run --dart-define=API_URL=https://...`
const apiUrl = String.fromEnvironment('API_URL', defaultValue: 'http://localhost:3000');

class ApiException implements Exception {
  ApiException(this.message);
  final String message;
  @override
  String toString() => message;
}

class Quote {
  Quote(this.amount, this.fee, this.total);
  final int amount;
  final int fee;
  final int total;
  factory Quote.fromJson(Map<String, dynamic> j) => Quote(j['amount'], j['fee'], j['total']);
}

class Operation {
  Operation(this.json);
  final Map<String, dynamic> json;

  String get id => json['id'];
  String get type => json['type'];
  String get status => json['status'];
  int get amount => json['amount'];
  int get fee => json['fee'];
  int get total => json['total'] ?? amount + fee;
  String? get withdrawalCode => json['withdrawalCode'];
  /// Page de paiement de l'agrégateur, quand la collecte se valide chez lui.
  String? get checkoutUrl => json['collectCheckoutUrl'];
  String? get failureReason => json['failureReason'];
  Operator? get source => json['sourceOperator'] == null ? null : Operator.fromId(json['sourceOperator']);
  Operator? get dest => json['destOperator'] == null ? null : Operator.fromId(json['destOperator']);
  String? get destMsisdn => json['destMsisdn'];
  DateTime get createdAt => DateTime.parse(json['createdAt']);

  bool get isFinal => const ['completed', 'failed', 'refunded', 'needs_review'].contains(status);

  String get statusLabel => switch (status) {
        'collect_pending' => 'Validez sur votre téléphone',
        'code_active' => 'Code de retrait actif',
        'payout_pending' => 'Envoi en cours',
        'completed' => 'Terminé',
        'failed' => 'Échec',
        'refund_pending' => 'Remboursement en cours',
        'refunded' => 'Remboursé',
        _ => 'À vérifier par le support',
      };

  String get title => switch (type) {
        'transfer' => 'Envoi vers ${dest?.short ?? ''} ${formatMsisdn(destMsisdn ?? '')}',
        'withdrawal' => 'Retrait d\'espèces',
        'deposit' => 'Dépôt vers ${dest?.short ?? ''} ${formatMsisdn(destMsisdn ?? '')}',
        _ => 'Rechargement du float',
      };
}

class LinkedWallet {
  LinkedWallet(this.operator, this.msisdn);
  final Operator operator;
  final String msisdn;
  factory LinkedWallet.fromJson(Map<String, dynamic> j) => LinkedWallet(Operator.fromId(j['operator']), j['msisdn']);
}

/// Client HTTP de l'API. Le jeton est gardé sur l'appareil.
class Api {
  Api._(this._prefs);
  final SharedPreferences _prefs;

  static Future<Api> create() async => Api._(await SharedPreferences.getInstance());

  String? get token => _prefs.getString('token');
  bool get isLoggedIn => token != null;

  /// Rôle lu dans le jeton (customer ou agent).
  String get role {
    final t = token;
    if (t == null) return 'customer';
    final payload = t.split('.')[1];
    final json = jsonDecode(utf8.decode(base64Url.decode(base64Url.normalize(payload))));
    return json['role'] ?? 'customer';
  }

  Future<void> logout() => _prefs.remove('token');

  /// Clé unique par opération : si le réseau coupe et que l'app renvoie, rien ne part deux fois.
  static String newIdempotencyKey() {
    final r = Random.secure();
    return List.generate(24, (_) => r.nextInt(16).toRadixString(16)).join();
  }

  Future<dynamic> _send(String method, String path, [Map<String, dynamic>? body]) async {
    final uri = Uri.parse('$apiUrl$path');
    final headers = {
      'Content-Type': 'application/json',
      if (token != null) 'Authorization': 'Bearer $token',
    };
    final res = switch (method) {
      'GET' => await http.get(uri, headers: headers),
      _ => await http.post(uri, headers: headers, body: jsonEncode(body ?? {})),
    };
    final data = res.body.isEmpty ? null : jsonDecode(res.body);
    if (res.statusCode >= 400) {
      final msg = data is Map ? data['message'] : null;
      throw ApiException(msg is List ? msg.join('\n') : (msg?.toString() ?? 'Erreur ${res.statusCode}'));
    }
    return data;
  }

  // Connexion
  Future<({String challengeId, String? devCode})> requestOtp(String phone) async {
    final j = await _send('POST', '/auth/otp/request', {'phone': phone});
    return (challengeId: j['challengeId'] as String, devCode: j['devCode'] as String?);
  }

  Future<bool> verifyOtp(String challengeId, String code) async {
    final j = await _send('POST', '/auth/otp/verify', {'challengeId': challengeId, 'code': code});
    await _prefs.setString('token', j['token']);
    return j['hasPin'] == true;
  }

  Future<void> setPin(String pin) => _send('POST', '/auth/pin', {'pin': pin});

  // Portefeuilles
  Future<List<LinkedWallet>> wallets() async =>
      (await _send('GET', '/wallets') as List).map((j) => LinkedWallet.fromJson(j)).toList();

  Future<void> linkWallet(Operator op, String msisdn) =>
      _send('POST', '/wallets', {'operator': op.id, 'msisdn': msisdn});

  // Opérations client
  Future<Quote> quoteTransfer(int amount) async => Quote.fromJson(await _send('POST', '/quotes/transfer', {'amount': amount}));
  Future<Quote> quoteWithdrawal(int amount) async => Quote.fromJson(await _send('POST', '/quotes/withdrawal', {'amount': amount}));

  Future<Operation> transfer({
    required String idempotencyKey,
    required String pin,
    required LinkedWallet source,
    required Operator dest,
    required String destMsisdn,
    required int amount,
  }) async =>
      Operation(await _send('POST', '/transfers', {
        'idempotencyKey': idempotencyKey,
        'pin': pin,
        'sourceOperator': source.operator.id,
        'sourceMsisdn': source.msisdn,
        'destOperator': dest.id,
        'destMsisdn': destMsisdn,
        'amount': amount,
      }));

  Future<Operation> withdraw({
    required String idempotencyKey,
    required String pin,
    required LinkedWallet source,
    required int amount,
  }) async =>
      Operation(await _send('POST', '/withdrawals', {
        'idempotencyKey': idempotencyKey,
        'pin': pin,
        'sourceOperator': source.operator.id,
        'sourceMsisdn': source.msisdn,
        'amount': amount,
      }));

  Future<Operation> operation(String id) async => Operation(await _send('GET', '/operations/$id'));

  Future<List<Operation>> history() async => (await _send('GET', '/operations') as List).map((j) => Operation(j)).toList();

  // Mode agent
  Future<({int float, int commissions})> agentBalances() async {
    final j = await _send('GET', '/agent/balances');
    return (float: j['float'] as int, commissions: j['commissions'] as int);
  }

  Future<int> redeemWithdrawal(String code, String pin) async {
    final j = await _send('POST', '/agent/withdrawals/redeem', {'code': code, 'pin': pin});
    return j['cashToHandOver'] as int;
  }

  Future<Operation> deposit({
    required String idempotencyKey,
    required String pin,
    required Operator dest,
    required String destMsisdn,
    required int amount,
  }) async =>
      Operation(await _send('POST', '/agent/deposits', {
        'idempotencyKey': idempotencyKey,
        'pin': pin,
        'destOperator': dest.id,
        'destMsisdn': destMsisdn,
        'amount': amount,
      }));
}
