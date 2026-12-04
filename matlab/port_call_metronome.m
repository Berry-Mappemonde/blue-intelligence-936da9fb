function interval_s = port_call_metronome(Tp)
%PORT_CALL_METRONOME Breathing metronome interval from a measured wave period.
%   interval_s equals Tp in seconds.
%   A missing, empty, non-finite, or non-positive Tp stays NaN.
%   No default period is substituted. This is not medical advice.
  if nargin < 1 || isempty(Tp) || ~isfinite(Tp) || Tp <= 0
    interval_s = NaN;
    return;
  end
  interval_s = Tp;
end
