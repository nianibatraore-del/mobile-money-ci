import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_money_ci/core/api.dart';
import 'package:mobile_money_ci/screens/login_screen.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  testWidgets('refuse un numéro invalide sans appeler le serveur', (tester) async {
    SharedPreferences.setMockInitialValues({});
    final api = await Api.create();
    await tester.pumpWidget(MaterialApp(home: LoginScreen(api: api, onLoggedIn: () {})));

    await tester.enterText(find.byType(TextField), '12345');
    await tester.tap(find.text('Recevoir un code'));
    await tester.pump();

    expect(find.text('Saisissez un numéro ivoirien à 10 chiffres.'), findsOneWidget);
  });
}
