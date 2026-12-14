import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_money_ci/core/api.dart';
import 'package:mobile_money_ci/core/operators.dart';
import 'package:mobile_money_ci/screens/deposit_screen.dart';

void main() {
  testWidgets('affiche le numéro du portefeuille choisi, à montrer à l\'agent', (tester) async {
    final wallets = [
      LinkedWallet(Operator.orange, '0758123456'),
      LinkedWallet(Operator.wave, '0501020304'),
    ];
    await tester.pumpWidget(MaterialApp(home: DepositScreen(wallets: wallets)));

    expect(find.text('07 58 12 34 56'), findsOneWidget);
    expect(find.text('Orange Money'), findsOneWidget);

    await tester.tap(find.text('Wave'));
    await tester.pump();

    expect(find.text('05 01 02 03 04'), findsOneWidget);
    expect(find.text('07 58 12 34 56'), findsNothing);
  });
}
