import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../core/api.dart';
import '../core/operators.dart';
import '../widgets/operator_picker.dart';
import '../widgets/pin_sheet.dart';
import 'operation_screen.dart';

/// Envoi vers n'importe quel réseau, frais affichés avant validation.
class SendScreen extends StatefulWidget {
  const SendScreen({super.key, required this.api, required this.wallets});
  final Api api;
  final List<LinkedWallet> wallets;

  @override
  State<SendScreen> createState() => _SendScreenState();
}

class _SendScreenState extends State<SendScreen> {
  late LinkedWallet _source = widget.wallets.first;
  final _number = TextEditingController();
  final _amount = TextEditingController();
  Operator? _dest;
  bool _destChosenByUser = false;
  Quote? _quote;
  Timer? _debounce;
  String? _error;
  bool _busy = false;
  // Une clé par écran : si l'utilisateur renvoie après une coupure, rien ne part deux fois.
  final _idempotencyKey = Api.newIdempotencyKey();

  int? get _amountValue => int.tryParse(_amount.text.replaceAll(RegExp(r'\D'), ''));

  void _onNumber(String v) {
    if (!_destChosenByUser) setState(() => _dest = detectNetwork(v));
  }

  void _onAmount(String _) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 400), () async {
      final a = _amountValue;
      if (a == null || a <= 0) return setState(() => _quote = null);
      try {
        final q = await widget.api.quoteTransfer(a);
        if (mounted) setState(() => _quote = q);
      } on ApiException catch (e) {
        if (mounted) setState(() => _error = e.message);
      }
    });
  }

  Future<void> _submit() async {
    final msisdn = normalizeMsisdn(_number.text);
    final q = _quote;
    if (msisdn == null || _dest == null || q == null) {
      return setState(() => _error = 'Vérifiez le numéro, le réseau et le montant.');
    }
    final pin = await askPin(
      context,
      title: 'Confirmez avec votre code',
      subtitle: '${fcfa(q.total)} depuis ${_source.operator.label}\nvers ${_dest!.short} ${formatMsisdn(msisdn)}',
    );
    if (pin == null) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final op = await widget.api.transfer(
        idempotencyKey: _idempotencyKey,
        pin: pin,
        source: _source,
        dest: _dest!,
        destMsisdn: msisdn,
        amount: q.amount,
      );
      if (!mounted) return;
      await Navigator.pushReplacement(context, MaterialPageRoute(builder: (_) => OperationScreen(api: widget.api, initial: op)));
    } on ApiException catch (e) {
      setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  void dispose() {
    _debounce?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final q = _quote;
    return Scaffold(
      appBar: AppBar(title: const Text('Envoyer de l\'argent')),
      body: ListView(padding: const EdgeInsets.all(20), children: [
        const Text('Depuis'),
        const SizedBox(height: 8),
        Wrap(spacing: 8, runSpacing: 8, children: [
          for (final w in widget.wallets)
            ChoiceChip(
              avatar: OperatorBadge(w.operator, size: 22),
              label: Text('${w.operator.short} ${formatMsisdn(w.msisdn).substring(0, 5)}…'),
              selected: identical(w, _source),
              onSelected: (_) => setState(() => _source = w),
            ),
        ]),
        const SizedBox(height: 20),
        TextField(
          controller: _number,
          onChanged: _onNumber,
          keyboardType: TextInputType.phone,
          decoration: const InputDecoration(labelText: 'Numéro du bénéficiaire', border: OutlineInputBorder()),
        ),
        const SizedBox(height: 12),
        const Text('Vers le réseau'),
        const SizedBox(height: 8),
        OperatorPicker(
          value: _dest,
          onChanged: (o) => setState(() {
            _dest = o;
            _destChosenByUser = true;
          }),
        ),
        const SizedBox(height: 4),
        const Text('Choisissez Wave si le bénéficiaire préfère recevoir sur Wave.', style: TextStyle(fontSize: 12)),
        const SizedBox(height: 20),
        TextField(
          controller: _amount,
          onChanged: _onAmount,
          keyboardType: TextInputType.number,
          style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w600),
          decoration: const InputDecoration(labelText: 'Montant (FCFA)', border: OutlineInputBorder()),
        ),
        if (q != null) ...[
          const SizedBox(height: 16),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(children: [
                _Line('Montant envoyé', fcfa(q.amount)),
                _Line('Frais', fcfa(q.fee)),
                const Divider(),
                _Line('Total débité sur ${_source.operator.short}', fcfa(q.total), bold: true),
              ]),
            ),
          ),
        ],
        if (_error != null) ...[
          const SizedBox(height: 12),
          Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
        ],
        const SizedBox(height: 24),
        FilledButton(
          onPressed: _busy ? null : _submit,
          child: const Padding(padding: EdgeInsets.all(14), child: Text('Continuer')),
        ),
      ]),
    );
  }
}

class _Line extends StatelessWidget {
  const _Line(this.label, this.value, {this.bold = false});
  final String label;
  final String value;
  final bool bold;

  @override
  Widget build(BuildContext context) {
    final style = TextStyle(fontWeight: bold ? FontWeight.bold : FontWeight.normal);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(children: [Expanded(child: Text(label, style: style)), Text(value, style: style)]),
    );
  }
}
