import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_money_ci/core/api.dart';
import 'package:mobile_money_ci/core/demo_backend.dart';

void main() {
  test('démo : un retrait donne un code que l\'agent peut servir', () async {
    final demo = DemoBackend.instance;
    final q = await demo.handle('POST', '/quotes/withdrawal', {'amount': 10000});
    expect(q, {'amount': 10000, 'fee': 100, 'total': 10100});

    final op = await demo.handle('POST', '/withdrawals', {'amount': 10000, 'sourceOperator': 'orange'});
    expect(op['status'], 'collect_pending');

    await Future.delayed(const Duration(seconds: 5));
    final ready = await demo.handle('GET', '/operations/${op['id']}', null);
    expect(ready['status'], 'code_active');

    final before = (await demo.handle('GET', '/agent/balances', null))['float'] as int;
    final r = await demo.handle('POST', '/agent/withdrawals/redeem', {'code': ready['withdrawalCode'], 'pin': '1234'});
    expect(r['cashToHandOver'], 10000);
    expect((await demo.handle('GET', '/agent/balances', null))['float'], before + 10000);

    expect(() => demo.handle('POST', '/agent/withdrawals/redeem', {'code': ready['withdrawalCode'], 'pin': '1234'}),
        throwsA(isA<ApiException>()));
  });
}
