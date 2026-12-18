import 'package:material_ui/material_ui.dart';

import '../core/api.dart';
import '../core/operators.dart';
import '../widgets/operator_picker.dart';
import '../widgets/pin_sheet.dart';
import 'operation_screen.dart';

/// Retrait d'espèces : l'app débite le portefeuille, puis affiche un code à présenter à l'agent.
class WithdrawScreen extends StatefulWidget {
  const WithdrawScreen({super.key, required this.api, required this.wallets});
  final Api api;
  final List<LinkedWallet> wallets;

  @override
  State<WithdrawScreen> createState() => _WithdrawScreenState();
}

class _WithdrawScreenState extends State<WithdrawScreen> {
  late LinkedWallet _source = widget.wallets.first;
  final _amount = TextEditingController();
  final _idempotencyKey = Api.newIdempotencyKey();
  Quote? _quote;
  String? _error;
  bool _busy = false;

  Future<void> _updateQuote(String v) async {
    final a = int.tryParse(v.replaceAll(RegExp(r'\D'), ''));
    if (a == null || a <= 0) return setState(() => _quote = null);
    try {
      final q = await widget.api.quoteWithdrawal(a);
      if (!mounted) return;
      setState(() {
        _quote = q;
        _error = null;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _quote = null;
        _error = e.message;
      });
    }
  }

  Future<void> _submit() async {
    final q = _quote;
    if (q == null) return setState(() => _error = 'Saisissez un montant.');
    final pin = await askPin(context, title: 'Confirmez le retrait', subtitle: '${fcfa(q.total)} depuis ${_source.operator.label}');
    if (pin == null) return;
    setState(() => _busy = true);
    try {
      final op = await widget.api.withdraw(idempotencyKey: _idempotencyKey, pin: pin, source: _source, amount: q.amount);
      if (!mounted) return;
      await Navigator.pushReplacement(context, MaterialPageRoute(builder: (_) => OperationScreen(api: widget.api, initial: op)));
    } on ApiException catch (e) {
      setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final q = _quote;
    return Scaffold(
      appBar: AppBar(title: const Text('Retirer des espèces')),
      body: ListView(padding: const EdgeInsets.all(20), children: [
        const Text('Le retrait se fait chez un agent du réseau. Vous recevrez un code valable 15 minutes à lui présenter.'),
        const SizedBox(height: 20),
        const Text('Depuis'),
        const SizedBox(height: 8),
        Wrap(spacing: 8, runSpacing: 8, children: [
          for (final w in widget.wallets)
            ChoiceChip(
              avatar: OperatorBadge(w.operator, size: 22),
              label: Text(w.operator.short),
              selected: identical(w, _source),
              onSelected: (_) => setState(() => _source = w),
            ),
        ]),
        const SizedBox(height: 20),
        TextField(
          controller: _amount,
          onChanged: _updateQuote,
          keyboardType: TextInputType.number,
          style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w600),
          decoration: const InputDecoration(labelText: 'Montant à retirer (FCFA)', border: OutlineInputBorder()),
        ),
        if (q != null)
          Padding(
            padding: const EdgeInsets.only(top: 12),
            child: Text('Frais : ${fcfa(q.fee)} · Total débité : ${fcfa(q.total)}'),
          ),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.only(top: 12),
            child: Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
          ),
        const SizedBox(height: 24),
        FilledButton(
          onPressed: _busy ? null : _submit,
          child: const Padding(padding: EdgeInsets.all(14), child: Text('Générer mon code de retrait')),
        ),
      ]),
    );
  }
}
