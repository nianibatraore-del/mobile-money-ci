import 'package:material_ui/material_ui.dart';

/// Demande le code PIN à 4 chiffres sur un clavier intégré. Retourne null si annulé.
Future<String?> askPin(BuildContext context, {required String title, String? subtitle}) {
  return showModalBottomSheet<String>(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    builder: (_) => _PinSheet(title: title, subtitle: subtitle),
  );
}

class _PinSheet extends StatefulWidget {
  const _PinSheet({required this.title, this.subtitle});
  final String title;
  final String? subtitle;

  @override
  State<_PinSheet> createState() => _PinSheetState();
}

class _PinSheetState extends State<_PinSheet> {
  String _pin = '';

  void _press(String k) {
    setState(() {
      if (k == '⌫') {
        if (_pin.isNotEmpty) _pin = _pin.substring(0, _pin.length - 1);
      } else if (_pin.length < 4) {
        _pin += k;
      }
    });
    if (_pin.length == 4) Navigator.pop(context, _pin);
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'];
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(24, 0, 24, 24),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Text(widget.title, style: Theme.of(context).textTheme.titleLarge),
          if (widget.subtitle != null) ...[
            const SizedBox(height: 8),
            Text(widget.subtitle!, textAlign: TextAlign.center),
          ],
          const SizedBox(height: 20),
          Semantics(
            label: '${_pin.length} chiffres saisis sur 4',
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: List.generate(
                4,
                (i) => Container(
                  margin: const EdgeInsets.symmetric(horizontal: 8),
                  width: 16,
                  height: 16,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    border: Border.all(color: scheme.primary, width: 2),
                    color: i < _pin.length ? scheme.primary : null,
                  ),
                ),
              ),
            ),
          ),
          const SizedBox(height: 20),
          GridView.count(
            shrinkWrap: true,
            crossAxisCount: 3,
            mainAxisSpacing: 12,
            crossAxisSpacing: 12,
            childAspectRatio: 1.6,
            physics: const NeverScrollableScrollPhysics(),
            children: [
              for (final k in keys)
                k.isEmpty
                    ? const SizedBox.shrink()
                    : FilledButton.tonal(
                        onPressed: () => _press(k),
                        child: k == '⌫'
                            ? const Icon(Icons.backspace_outlined, semanticLabel: 'Effacer')
                            : Text(k, style: const TextStyle(fontSize: 22)),
                      ),
            ],
          ),
        ]),
      ),
    );
  }
}
