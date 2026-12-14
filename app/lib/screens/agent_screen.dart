import 'package:material_ui/material_ui.dart';

import '../core/api.dart';
import '../core/operators.dart';
import '../widgets/operator_picker.dart';
import '../widgets/pin_sheet.dart';

/// Mode agent : servir un retrait avec le code du client, enregistrer un dépôt, suivre son float.
class AgentScreen extends StatefulWidget {
  const AgentScreen({super.key, required this.api});
  final Api api;

  @override
  State<AgentScreen> createState() => _AgentScreenState();
}

class _AgentScreenState extends State<AgentScreen> {
  late Future<({int float, int commissions})> _balances = widget.api.agentBalances();
  final _code = TextEditingController();
  final _depositNumber = TextEditingController();
  final _depositAmount = TextEditingController();
  Operator? _depositNetwork;
  String? _message;
  bool _busy = false;

  void _reload() => setState(() { _balances = widget.api.agentBalances(); });

  Future<void> _guard(Future<String> Function() f) async {
    setState(() {
      _busy = true;
      _message = null;
    });
    try {
      final msg = await f();
      setState(() => _message = msg);
      _reload();
    } on ApiException catch (e) {
      setState(() => _message = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _redeem() => _guard(() async {
        final pin = await askPin(context, title: 'Code PIN agent');
        if (pin == null) return 'Annulé.';
        final cash = await widget.api.redeemWithdrawal(_code.text, pin);
        _code.clear();
        return 'Code valide : remettez ${fcfa(cash)} au client.';
      });

  Future<void> _deposit() => _guard(() async {
        final msisdn = normalizeMsisdn(_depositNumber.text);
        final amount = int.tryParse(_depositAmount.text.replaceAll(RegExp(r'\D'), ''));
        final net = _depositNetwork ?? detectNetwork(_depositNumber.text);
        if (msisdn == null || amount == null || net == null) return 'Vérifiez le numéro, le réseau et le montant.';
        final pin = await askPin(context, title: 'Confirmer le dépôt', subtitle: '${fcfa(amount)} vers ${net.short} ${formatMsisdn(msisdn)}');
        if (pin == null) return 'Annulé.';
        await widget.api.deposit(idempotencyKey: Api.newIdempotencyKey(), pin: pin, dest: net, destMsisdn: msisdn, amount: amount);
        _depositNumber.clear();
        _depositAmount.clear();
        return 'Dépôt enregistré : le client reçoit ${fcfa(amount)} sur ${net.short}.';
      });

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    return ListView(padding: const EdgeInsets.all(20), children: [
      Text('Mode agent', style: text.headlineSmall?.copyWith(fontWeight: FontWeight.bold)),
      const SizedBox(height: 12),
      FutureBuilder(
        future: _balances,
        builder: (_, snap) => Row(children: [
          Expanded(child: _Stat('Float disponible', snap.hasData ? fcfa(snap.data!.float) : '…')),
          const SizedBox(width: 12),
          Expanded(child: _Stat('Commissions', snap.hasData ? fcfa(snap.data!.commissions) : '…')),
        ]),
      ),
      if (_message != null)
        Padding(padding: const EdgeInsets.only(top: 16), child: Text(_message!, style: text.titleSmall)),
      const SizedBox(height: 24),
      Text('Servir un retrait', style: text.titleMedium),
      const SizedBox(height: 8),
      TextField(
        controller: _code,
        keyboardType: TextInputType.number,
        style: const TextStyle(fontSize: 20, letterSpacing: 2),
        decoration: const InputDecoration(labelText: 'Code du client', border: OutlineInputBorder()),
      ),
      const SizedBox(height: 8),
      FilledButton(onPressed: _busy ? null : _redeem, child: const Text('Vérifier le code')),
      const SizedBox(height: 32),
      Text('Enregistrer un dépôt', style: text.titleMedium),
      const SizedBox(height: 8),
      TextField(
        controller: _depositNumber,
        keyboardType: TextInputType.phone,
        onChanged: (v) => setState(() => _depositNetwork = detectNetwork(v)),
        decoration: const InputDecoration(labelText: 'Numéro du client', border: OutlineInputBorder()),
      ),
      const SizedBox(height: 8),
      OperatorPicker(value: _depositNetwork, onChanged: (o) => setState(() => _depositNetwork = o)),
      const SizedBox(height: 8),
      TextField(
        controller: _depositAmount,
        keyboardType: TextInputType.number,
        decoration: const InputDecoration(labelText: 'Montant reçu en espèces (FCFA)', border: OutlineInputBorder()),
      ),
      const SizedBox(height: 8),
      FilledButton(onPressed: _busy ? null : _deposit, child: const Text('Enregistrer le dépôt')),
    ]);
  }
}

class _Stat extends StatelessWidget {
  const _Stat(this.label, this.value);
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) => Card(
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(label, style: Theme.of(context).textTheme.bodySmall),
            const SizedBox(height: 4),
            Text(value, style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold)),
          ]),
        ),
      );
}
