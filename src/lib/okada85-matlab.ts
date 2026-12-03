// MATLAB port of okada85 in tsunami-physics.ts. The same text is committed as matlab/okada85.m
// and appended as a local function to generated tsunami scripts (a test keeps them identical).
export const OKADA85_MATLAB = String.raw`function [ux, uy, uz] = okada85(x, y, depth, dipDeg, L, W, U1, U2, U3, nu)
%OKADA85 Surface displacement of a finite rectangular fault in an elastic half-space.
%   Okada, Y. (1985) Surface deformation due to shear and tensile faults in a
%   half-space. Bull. Seismol. Soc. Am. 75(4):1135-1154.
%   Line-by-line port of okada85 in src/lib/tsunami-physics.ts (Blue Intelligence).
%   Conventions: x along strike, y across strike, depth = bottom-edge reference depth d,
%   fault from xi = 0..L and eta = 0..W, one consistent distance unit (km).
%   U1 strike-slip, U2 dip-slip, U3 tensile; displacements use the slip unit.
%   nu defaults to 0.25 and U3 to 0. Base MATLAB only, no toolbox.
%   Validated against Okada (1985) Table 2 case 2 (see okada85_check.m).
if nargin < 9 || isempty(U3)
    U3 = 0;
end
if nargin < 10 || isempty(nu)
    nu = 0.25;
end
values = [x, y, depth, dipDeg, L, W, U1, U2, U3, nu];
if ~all(isfinite(values)) || depth <= 0 || L <= 0 || W <= 0 || dipDeg <= 0 || dipDeg > 90 || nu < 0 || nu >= 0.5
    error('okada85:invalid', 'Invalid Okada geometry or elastic parameters');
end
dip = dipDeg * pi / 180;
p = y * cos(dip) + depth * sin(dip);
q = y * sin(dip) - depth * cos(dip);
f = 1 / (2 * pi);
ux = f * (-U1 * okChinnery(@okUxSs, x, p, L, W, q, dip, nu) - U2 * okChinnery(@okUxDs, x, p, L, W, q, dip, nu) + U3 * okChinnery(@okUxTf, x, p, L, W, q, dip, nu));
uy = f * (-U1 * okChinnery(@okUySs, x, p, L, W, q, dip, nu) - U2 * okChinnery(@okUyDs, x, p, L, W, q, dip, nu) + U3 * okChinnery(@okUyTf, x, p, L, W, q, dip, nu));
uz = f * (-U1 * okChinnery(@okUzSs, x, p, L, W, q, dip, nu) - U2 * okChinnery(@okUzDs, x, p, L, W, q, dip, nu) + U3 * okChinnery(@okUzTf, x, p, L, W, q, dip, nu));
end

function v = okChinnery(fn, x, p, L, W, q, dip, nu)
v = fn(x, p, q, dip, nu) - fn(x, p - W, q, dip, nu) - fn(x - L, p, q, dip, nu) + fn(x - L, p - W, q, dip, nu);
end

function v = okAtanTerm(xi, eta, q, r)
if q == 0
    v = 0;
else
    v = atan(xi * eta / (q * r));
end
end

function r = okRadius(xi, eta, q)
r = sqrt(xi * xi + eta * eta + q * q);
end

function v = okI5(xi, eta, q, dip, nu, r, db)
c = cos(dip);
s = sin(dip);
X = sqrt(xi * xi + q * q);
if abs(c) > 1e-12
    if xi == 0
        v = 0;
    else
        v = (1 - 2 * nu) * 2 / c * atan((eta * (X + q * c) + X * (r + X) * s) / (xi * (r + X) * c));
    end
else
    v = -(1 - 2 * nu) * xi * s / (r + db);
end
end

function v = okI4(eta, q, dip, nu, r, db)
c = cos(dip);
s = sin(dip);
if abs(c) > 1e-12
    v = (1 - 2 * nu) / c * (log(r + db) - s * log(r + eta));
else
    v = -(1 - 2 * nu) * q / (r + db);
end
end

function v = okI3(eta, q, dip, nu, r)
c = cos(dip);
s = sin(dip);
yb = eta * c + q * s;
db = eta * s - q * c;
if abs(c) > 1e-12
    v = (1 - 2 * nu) * (yb / (c * (r + db)) - log(r + eta)) + s / c * okI4(eta, q, dip, nu, r, db);
else
    v = (1 - 2 * nu) / 2 * (eta / (r + db) + yb * q / (r + db)^2 - log(r + eta));
end
end

function v = okI2(eta, q, dip, nu, r)
v = (1 - 2 * nu) * (-log(r + eta)) - okI3(eta, q, dip, nu, r);
end

function v = okI1(xi, eta, q, dip, nu, r)
c = cos(dip);
s = sin(dip);
db = eta * s - q * c;
if abs(c) > 1e-12
    v = (1 - 2 * nu) * (-xi) / (c * (r + db)) - s / c * okI5(xi, eta, q, dip, nu, r, db);
else
    v = -(1 - 2 * nu) / 2 * xi * q / (r + db)^2;
end
end

function v = okUxSs(xi, eta, q, dip, nu)
r = okRadius(xi, eta, q);
v = xi * q / (r * (r + eta)) + okI1(xi, eta, q, dip, nu, r) * sin(dip) + okAtanTerm(xi, eta, q, r);
end

function v = okUySs(xi, eta, q, dip, nu)
r = okRadius(xi, eta, q);
c = cos(dip);
s = sin(dip);
v = (eta * c + q * s) * q / (r * (r + eta)) + q * c / (r + eta) + okI2(eta, q, dip, nu, r) * s;
end

function v = okUzSs(xi, eta, q, dip, nu)
r = okRadius(xi, eta, q);
c = cos(dip);
s = sin(dip);
db = eta * s - q * c;
v = db * q / (r * (r + eta)) + q * s / (r + eta) + okI4(eta, q, dip, nu, r, db) * s;
end

function v = okUxDs(xi, eta, q, dip, nu)
r = okRadius(xi, eta, q);
v = q / r - okI3(eta, q, dip, nu, r) * sin(dip) * cos(dip);
end

function v = okUyDs(xi, eta, q, dip, nu)
r = okRadius(xi, eta, q);
c = cos(dip);
s = sin(dip);
v = (eta * c + q * s) * q / (r * (r + xi)) - okI1(xi, eta, q, dip, nu, r) * s * c + c * okAtanTerm(xi, eta, q, r);
end

function v = okUzDs(xi, eta, q, dip, nu)
r = okRadius(xi, eta, q);
c = cos(dip);
s = sin(dip);
db = eta * s - q * c;
v = db * q / (r * (r + xi)) - okI5(xi, eta, q, dip, nu, r, db) * s * c + s * okAtanTerm(xi, eta, q, r);
end

function v = okUxTf(xi, eta, q, dip, nu)
r = okRadius(xi, eta, q);
s = sin(dip);
v = q * q / (r * (r + eta)) - okI3(eta, q, dip, nu, r) * s * s;
end

function v = okUyTf(xi, eta, q, dip, nu)
r = okRadius(xi, eta, q);
c = cos(dip);
s = sin(dip);
v = -(eta * s - q * c) * q / (r * (r + xi)) - s * xi * q / (r * (r + eta)) - okI1(xi, eta, q, dip, nu, r) * s * s + s * okAtanTerm(xi, eta, q, r);
end

function v = okUzTf(xi, eta, q, dip, nu)
r = okRadius(xi, eta, q);
c = cos(dip);
s = sin(dip);
db = eta * s - q * c;
v = (eta * c + q * s) * q / (r * (r + xi)) + c * xi * q / (r * (r + eta)) - okI5(xi, eta, q, dip, nu, r, db) * s * s - c * okAtanTerm(xi, eta, q, r);
end
`;
