import 'package:material_ui/material_ui.dart';

import '../core/api.dart';
import '../core/operators.dart';
import '../widgets/operator_picker.dart';
import 'send_screen.dart';
import 'withdraw_screen.dart';

/// Accueil : actions principales et portefeuilles liés.
class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key, required this.api});
  final Api api;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  late Future<List<LinkedWallet>> _wallets = widget.api.wallets();

  void _reload() => setState(() { _wallets = widget.api.wallets(); });

  Future<void> _addWallet() async {
    Operator? op;
    final number = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          title: const Text('Lier un portefeuille'),
          content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            OperatorPicker(value: op, onChanged: (o) => setLocal(() => op = o)),
            const SizedBox(height: 12),
            TextField(
              controller: number,
              keyboardType: TextInputType.phone,
              decoration: const InputDecoration(labelText: 'Numéro du portefeuille'),
            ),
          ]),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Annuler')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Lier')),
          ],
        ),
      ),
    );
    final msisdn = normalizeMsisdn(number.text);
    if (ok != true || op == null || msisdn == null) return;
    try {
      await widget.api.linkWallet(op!, msisdn);
      _reload();
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  Future<void> _open(Widget screen) async {
    await Navigator.push(context, MaterialPageRoute(builder: (_) => screen));
    _reload();
  }

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    return FutureBuilder<List<LinkedWallet>>(
      future: _wallets,
      builder: (context, snap) {
        final wallets = snap.data ?? const <LinkedWallet>[];
        final hasWallet = wallets.isNotEmpty;
        return RefreshIndicator(
          onRefresh: () async => _reload(),
          child: ListView(padding: const EdgeInsets.all(20), children: [
            Text('Bonjour', style: text.headlineSmall?.copyWith(fontWeight: FontWeight.bold)),
            const SizedBox(height: 16),
            Row(children: [
              Expanded(
                child: _Action(
                  icon: Icons.arrow_forward,
                  label: 'Envoyer',
                  onTap: hasWallet ? () => _open(SendScreen(api: widget.api, wallets: wallets)) : null,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: _Action(
                  icon: Icons.payments_outlined,
                  label: 'Retrait',
                  onTap: hasWallet ? () => _open(WithdrawScreen(api: widget.api, wallets: wallets)) : null,
                ),
              ),
            ]),
            if (!hasWallet && snap.connectionState == ConnectionState.done)
              const Padding(
                padding: EdgeInsets.only(top: 12),
                child: Text('Liez un portefeuille pour commencer.'),
              ),
            const SizedBox(height: 24),
            Row(children: [
              Expanded(child: Text('Mes portefeuilles', style: text.titleMedium)),
              TextButton.icon(onPressed: _addWallet, icon: const Icon(Icons.add), label: const Text('Lier')),
            ]),
            if (snap.hasError) Text('Impossible de charger vos portefeuilles : ${snap.error}'),
            for (final w in wallets)
              Card(
                child: ListTile(
                  leading: OperatorBadge(w.operator),
                  title: Text(w.operator.label),
                  subtitle: Text(formatMsisdn(w.msisdn)),
                ),
              ),
          ]),
        );
      },
    );
  }
}

class _Action extends StatelessWidget {
  const _Action({required this.icon, required this.label, this.onTap});
  final IconData icon;
  final String label;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) => FilledButton.tonal(
        onPressed: onTap,
        style: FilledButton.styleFrom(padding: const EdgeInsets.symmetric(vertical: 18)),
        child: Column(children: [Icon(icon), const SizedBox(height: 6), Text(label)]),
      );
}
