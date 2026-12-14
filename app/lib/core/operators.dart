import 'package:material_ui/material_ui.dart';

/// Les quatre portefeuilles couverts par la V1.
enum Operator {
  orange('orange', 'Orange Money', 'Orange', Color(0xFFFF7900), Colors.black),
  mtn('mtn', 'MTN MoMo', 'MTN', Color(0xFFFFCC00), Colors.black),
  moov('moov', 'Moov Money', 'Moov', Color(0xFF0B5CAB), Colors.white),
  wave('wave', 'Wave', 'Wave', Color(0xFF1DC8FF), Colors.black);

  const Operator(this.id, this.label, this.short, this.color, this.onColor);

  final String id;
  final String label;
  final String short;
  final Color color;
  final Color onColor;

  static Operator fromId(String id) => Operator.values.firstWhere((o) => o.id == id);
}

/// Numéro national à 10 chiffres, ou null s'il n'est pas valide.
String? normalizeMsisdn(String raw) {
  var digits = raw.replaceAll(RegExp(r'\D'), '');
  if (digits.length == 13 && digits.startsWith('225')) digits = digits.substring(3);
  return RegExp(r'^0[157]\d{8}$').hasMatch(digits) ? digits : null;
}

/// Réseau déduit du préfixe : 07 Orange, 05 MTN, 01 Moov.
/// Wave fonctionne sur tout numéro : l'utilisateur le choisit lui-même.
Operator? detectNetwork(String raw) {
  final n = normalizeMsisdn(raw);
  if (n == null) return null;
  return switch (n.substring(0, 2)) {
    '07' => Operator.orange,
    '05' => Operator.mtn,
    _ => Operator.moov,
  };
}

/// "07 58 12 34 56"
String formatMsisdn(String msisdn) {
  final d = msisdn.replaceAll(RegExp(r'\D'), '');
  final parts = <String>[];
  for (var i = 0; i < d.length; i += 2) {
    parts.add(d.substring(i, i + 2 > d.length ? d.length : i + 2));
  }
  return parts.join(' ');
}

/// "10 000 FCFA"
String fcfa(num amount) {
  final s = amount.round().toString();
  final buf = StringBuffer();
  for (var i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 == 0) buf.write(' ');
    buf.write(s[i]);
  }
  return '$buf FCFA';
}
