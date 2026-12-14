import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_money_ci/core/operators.dart';

void main() {
  test('normalise les numéros ivoiriens', () {
    expect(normalizeMsisdn('07 58 12 34 56'), '0758123456');
    expect(normalizeMsisdn('+225 0501020304'), '0501020304');
    expect(normalizeMsisdn('12345'), isNull);
  });

  test('détecte le réseau par le préfixe', () {
    expect(detectNetwork('0758123456'), Operator.orange);
    expect(detectNetwork('0558123456'), Operator.mtn);
    expect(detectNetwork('0158123456'), Operator.moov);
    expect(detectNetwork('abc'), isNull);
  });

  test('formate les montants et les numéros', () {
    expect(fcfa(10000), '10 000 FCFA');
    expect(fcfa(950), '950 FCFA');
    expect(formatMsisdn('0758123456'), '07 58 12 34 56');
  });
}
