import 'dart:convert';
import 'dart:math';

import 'api.dart';

/// Faux serveur, en mémoire, pour la version de démonstration (`--dart-define=DEMO=true`).
///
/// L'app fonctionne sans API ni agrégateur : rien ne quitte le téléphone et aucun argent ne circule.
/// Les réponses ont la même forme que celles de l'API NestJS, pour que les écrans soient les mêmes.
class DemoBackend {
  DemoBackend._();
  static final instance = DemoBackend._();

  final _rand = Random();
  bool _hasPin = false;
  int _float = 250000;
  int _commissions = 3450;
  final List<Map<String, dynamic>> _wallets = [
    {'operator': 'orange', 'msisdn': '0758123456'},
    {'operator': 'wave', 'msisdn': '0758123456'},
  ];
  late final List<Map<String, dynamic>> _ops = [
    _op('deposit', 'completed', 20000, 0, dest: 'orange', destMsisdn: '0758123456', ago: const Duration(days: 1, hours: 3)),
    _op('withdrawal', 'completed', 10000, 100, source: 'wave', ago: const Duration(days: 3)),
  ];

  /// Moment où une demande de paiement simulée est « validée » par le client.
  final Map<String, DateTime> _validatesAt = {};

  Map<String, dynamic> _op(String type, String status, int amount, int fee,
      {String? source, String? dest, String? destMsisdn, Duration ago = Duration.zero}) {
    return {
      'id': _uuid(),
      'type': type,
      'status': status,
      'amount': amount,
      'fee': fee,
      'total': amount + fee,
      'sourceOperator': source,
      'destOperator': dest,
      'destMsisdn': destMsisdn,
      'createdAt': DateTime.now().subtract(ago).toUtc().toIso8601String(),
    };
  }

  String _uuid() => List.generate(32, (_) => _rand.nextInt(16).toRadixString(16)).join();

  /// Même calcul que l'API : 1 % avec 100 FCFA minimum, total arrondi au multiple de 5.
  Map<String, int> _quote(int amount) {
    var fee = max(100, (amount * 100 / 10000).ceil());
    fee += (5 - ((amount + fee) % 5)) % 5;
    return {'amount': amount, 'fee': fee, 'total': amount + fee};
  }

  int _amount(Map<String, dynamic>? body) {
    final a = body?['amount'];
    if (a is! int || a <= 0) throw ApiException('Saisissez un montant.');
    if (a % 5 != 0) throw ApiException('Le montant doit être un multiple de 5 FCFA.');
    if (a > 500000) throw ApiException('Montant maximum : 500 000 FCFA.');
    return a;
  }

  /// Faux jeton au format JWT : seul le rôle est lu par l'app. Le compte démo est agent,
  /// pour montrer aussi l'onglet Agent.
  String _token() {
    String part(Map<String, dynamic> m) => base64Url.encode(utf8.encode(jsonEncode(m))).replaceAll('=', '');
    return '${part({'alg': 'none'})}.${part({'sub': 'demo', 'role': 'agent'})}.demo';
  }

  void _advance() {
    final now = DateTime.now();
    for (final op in _ops) {
      final at = _validatesAt[op['id']];
      if (op['status'] == 'collect_pending' && at != null && now.isAfter(at)) {
        op['status'] = 'code_active';
        op['withdrawalCode'] = (100000 + _rand.nextInt(900000)).toString();
      }
    }
  }

  Future<dynamic> handle(String method, String path, Map<String, dynamic>? body) async {
    await Future.delayed(const Duration(milliseconds: 400)); // comme un vrai réseau
    _advance();
    final result = _route(method, path, body);
    return result == null ? null : jsonDecode(jsonEncode(result));
  }

  dynamic _route(String method, String path, Map<String, dynamic>? body) {
    switch ((method, path)) {
      case ('POST', '/auth/otp/request'):
        return {'challengeId': 'demo', 'devCode': '123456'};
      case ('POST', '/auth/otp/verify'):
        return {'token': _token(), 'hasPin': _hasPin};
      case ('POST', '/auth/pin'):
        _hasPin = true;
        return {'ok': true};
      case ('GET', '/wallets'):
        return _wallets;
      case ('POST', '/wallets'):
        final w = {'operator': body!['operator'], 'msisdn': body['msisdn']};
        if (_wallets.any((x) => x['operator'] == w['operator'] && x['msisdn'] == w['msisdn'])) {
          throw ApiException('Ce portefeuille est déjà lié.');
        }
        _wallets.add(w);
        return w;
      case ('POST', '/quotes/withdrawal'):
        return _quote(_amount(body));
      case ('POST', '/withdrawals'):
        final q = _quote(_amount(body));
        final op = _op('withdrawal', 'collect_pending', q['amount']!, q['fee']!, source: body!['sourceOperator']);
        _validatesAt[op['id']] = DateTime.now().add(const Duration(seconds: 5));
        _ops.insert(0, op);
        return op;
      case ('GET', '/operations'):
        return _ops;
      case ('GET', '/agent/balances'):
        return {'float': _float, 'commissions': _commissions};
      case ('POST', '/agent/withdrawals/redeem'):
        final code = (body!['code'] as String).replaceAll(RegExp(r'\D'), '');
        final op = _ops.where((o) => o['status'] == 'code_active' && o['withdrawalCode'] == code).firstOrNull;
        if (op == null) throw ApiException('Code inconnu ou expiré.');
        op['status'] = 'completed';
        op.remove('withdrawalCode');
        _float += op['amount'] as int;
        _commissions += (op['fee'] as int) ~/ 2;
        return {'cashToHandOver': op['amount']};
      case ('POST', '/agent/deposits'):
        final amount = _amount(body);
        if (amount > _float) throw ApiException('Float insuffisant.');
        _float -= amount;
        final op = _op('deposit', 'completed', amount, 0, dest: body!['destOperator'], destMsisdn: body['destMsisdn']);
        _ops.insert(0, op);
        return op;
    }
    if (method == 'GET' && path.startsWith('/operations/')) {
      final id = path.substring('/operations/'.length);
      final op = _ops.where((o) => o['id'] == id).firstOrNull;
      if (op == null) throw ApiException('Opération introuvable.');
      return op;
    }
    throw ApiException('Non disponible dans la démo.');
  }
}
