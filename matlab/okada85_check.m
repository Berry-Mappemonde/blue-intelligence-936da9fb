% okada85_check.m - Blue Intelligence
% Checks okada85.m against Okada, Y. (1985) BSSA 75(4):1135-1154, Table 2 case 2.
% Expected values are copied from src/lib/fixtures/okada85-table2.json.
% Base MATLAB only. Run from the matlab/ folder (okada85.m must be on the path).
x = 2;
y = 3;
d = 4;
dipDeg = 70;
L = 3;
W = 2;
nu = 0.25;
tol = 1e-3;
expectedStrikeSlip = [-0.008689, -0.004298, -0.002747];
expectedDipSlip = [-0.004682, -0.03527, -0.03564];
expectedTensile = [-0.000266, 0.01056, 0.003214];
[ux, uy, uz] = okada85(x, y, d, dipDeg, L, W, 1, 0, 0, nu);
checkCase('strike-slip U1', [ux, uy, uz], expectedStrikeSlip, tol);
[ux, uy, uz] = okada85(x, y, d, dipDeg, L, W, 0, 1, 0, nu);
checkCase('dip-slip U2', [ux, uy, uz], expectedDipSlip, tol);
[ux, uy, uz] = okada85(x, y, d, dipDeg, L, W, 0, 0, 1, nu);
checkCase('tensile U3', [ux, uy, uz], expectedTensile, tol);
fprintf('okada85 matches Okada (1985) Table 2 case 2 within relative tolerance %g.\n', tol);

function checkCase(name, got, expected, tol)
fprintf('%s: ux %.6e uy %.6e uz %.6e\n', name, got(1), got(2), got(3));
assert(all(abs(got - expected) <= tol * abs(expected)), 'okada85:check', '%s does not match Okada (1985) Table 2 case 2', name);
end
