import 'package:material_ui/material_ui.dart';

import '../core/api.dart';
import '../core/operators.dart';
import '../widgets/pin_sheet.dart';

/// Connexion par numéro + code SMS, puis création du code PIN.
class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key, required this.api, required this.onLoggedIn});
  final Api api;
  final VoidCallback onLoggedIn;

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _phone = TextEditingController();
  final _code = TextEditingController();
  String? _challengeId;
  String? _error;
  bool _busy = false;

  Future<void> _run(Future<void> Function() f) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await f();
    } on ApiException catch (e) {
      setState(() => _error = e.message);
    } catch (_) {
      setState(() => _error = 'Connexion impossible. Vérifiez votre réseau.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _requestCode() => _run(() async {
        final phone = normalizeMsisdn(_phone.text);
        if (phone == null) throw ApiException('Saisissez un numéro ivoirien à 10 chiffres.');
        final r = await widget.api.requestOtp(phone);
        setState(() => _challengeId = r.challengeId);
        if (r.devCode != null) _code.text = r.devCode!; // mode développement
      });

  Future<void> _verify() => _run(() async {
        final hasPin = await widget.api.verifyOtp(_challengeId!, _code.text.trim());
        if (!hasPin) {
          if (!mounted) return;
          final pin = await askPin(context, title: 'Créez votre code PIN', subtitle: 'Il protège chaque opération.');
          if (pin == null) throw ApiException('Le code PIN est obligatoire.');
          await widget.api.setPin(pin);
        }
        widget.onLoggedIn();
      });

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    return Scaffold(
      body: SafeArea(
        child: ListView(padding: const EdgeInsets.all(24), children: [
          const SizedBox(height: 40),
          Text('Bienvenue', style: text.headlineMedium?.copyWith(fontWeight: FontWeight.bold)),
          const SizedBox(height: 8),
          const Text('Orange Money, MTN MoMo, Moov Money et Wave dans une seule app.'),
          if (demoMode) ...[
            const SizedBox(height: 16),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Text(
                  'Version de démonstration : aucun argent ne circule. Saisissez n\'importe quel numéro '
                  'ivoirien (ex. 07 58 12 34 56), puis n\'importe quel code PIN à 4 chiffres.',
                  style: text.bodySmall,
                ),
              ),
            ),
          ],
          const SizedBox(height: 32),
          TextField(
            controller: _phone,
            enabled: _challengeId == null,
            keyboardType: TextInputType.phone,
            decoration: const InputDecoration(labelText: 'Votre numéro', hintText: '07 00 00 00 00', border: OutlineInputBorder()),
          ),
          if (_challengeId != null) ...[
            const SizedBox(height: 16),
            TextField(
              controller: _code,
              keyboardType: TextInputType.number,
              maxLength: 6,
              decoration: const InputDecoration(labelText: 'Code reçu par SMS', border: OutlineInputBorder()),
            ),
          ],
          if (_error != null) ...[
            const SizedBox(height: 8),
            Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
          ],
          const SizedBox(height: 24),
          FilledButton(
            onPressed: _busy ? null : (_challengeId == null ? _requestCode : _verify),
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Text(_challengeId == null ? 'Recevoir un code' : 'Valider'),
            ),
          ),
        ]),
      ),
    );
  }
}
