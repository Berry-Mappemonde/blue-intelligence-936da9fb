% sediment_wave_balance.m - Blue Intelligence
% Deep-water wave energy flux and sediment-budget checks.
% Not for navigation. Ne pas utiliser pour la navigation.
% P = rho * g^2 * Hs^2 * Te / (64 * pi)   (W/m)
% rho = 1025 kg/m^3, g = 9.81 m/s^2
% Qs (t/day) = Q (m^3/s) * SSC (mg/L) * 0.0864
% Turbidity is never an input to sedimentFlux. NDBC MM stays NaN.
% CERC longshore transport is parametric (K = 0.39) and stays NaN
% until a breaker angle (user input) is supplied.
% Companion table: sediment_wave_balance.csv
% ETOPO is not read. This script does not compute under-keel clearance.

rho = 1025;
g = 9.81;
Hs = 1;
Te = 10;
P = waveEnergyFlux(Hs, Te, rho, g);
Pkw = P / 1000;
fprintf('canonical P = %.6f kW/m\n', Pkw);
if abs(Pkw - 4.9) > 0.05
  error('sediment_wave_balance:check', 'Expected P approximately 4.9 kW/m');
end
if ~isnan(sedimentFlux(1, NaN))
  error('sediment_wave_balance:ssc', 'Missing SSC must stay NaN');
end
if ~isnan(cercLongshore(P, NaN, 0.39, 2650, 0.4, rho, g))
  error('sediment_wave_balance:cerc', 'CERC without a breaker angle must stay NaN');
end

function P = waveEnergyFlux(Hs, Te, rho, g)
if ~(isfinite(Hs) && isfinite(Te) && isfinite(rho) && isfinite(g) && Hs >= 0 && Te > 0 && rho > 0 && g > 0)
  P = NaN;
  return
end
P = rho * g^2 * Hs^2 * Te / (64 * pi);
end

function Qs = sedimentFlux(Q, ssc)
if ~(isfinite(Q) && isfinite(ssc) && Q >= 0 && ssc >= 0)
  Qs = NaN;
  return
end
Qs = Q * ssc * 0.0864;
end

function Qv = cercLongshore(powerW, angleDeg, K, rhoS, porosity, rho, g)
if ~(isfinite(powerW) && isfinite(angleDeg) && isfinite(K) && isfinite(rhoS) && isfinite(porosity) && isfinite(rho) && isfinite(g))
  Qv = NaN;
  return
end
denom = (rhoS - rho) * g * (1 - porosity);
if ~(denom > 0)
  Qv = NaN;
  return
end
alpha = angleDeg * pi / 180;
Pl = powerW * sin(alpha) * cos(alpha);
Qv = (K * Pl) / denom;
end
