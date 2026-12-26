import { IconButton, Tooltip } from '@chakra-ui/react';
import rmgRuntime from '@railmapgen/rmg-runtime';
import { useTranslation } from 'react-i18next';
import { MdMap } from 'react-icons/md';
import { Events } from '../../constants/constants';
import { useRootDispatch, useRootSelector } from '../../redux';
import { setMapEnabled } from '../../redux/param/param-slice';
import { resolveViewportMapRegion } from '../../util/analytics';
import { getCanvasSize } from '../../util/helpers';
import { useWindowSize } from '../../util/hooks';

export const MapToggleButton = () => {
    const { t } = useTranslation();
    const dispatch = useRootDispatch();
    const { mapEnabled, svgViewBoxMin, svgViewBoxZoom } = useRootSelector(state => state.param.present);
    const {
        telemetry: { project: isAllowProjectTelemetry },
    } = useRootSelector(state => state.app);
    const windowSize = useWindowSize();
    const label = t(mapEnabled ? 'header.mapToggle.hide' : 'header.mapToggle.show');

    const handleToggle = () => {
        const nextEnabled = !mapEnabled;
        dispatch(setMapEnabled(nextEnabled));
        if (rmgRuntime.isAllowAnalytics()) {
            const { width, height } = getCanvasSize(windowSize);
            rmgRuntime.event(Events.TOGGLE_MAP, {
                enabled: nextEnabled,
                ...(nextEnabled && isAllowProjectTelemetry
                    ? { region: resolveViewportMapRegion(svgViewBoxMin, svgViewBoxZoom, width, height) }
                    : {}),
            });
        }
    };

    return (
        <Tooltip label={label} hasArrow>
            <IconButton
                size="sm"
                variant="ghost"
                colorScheme="gray"
                isActive={mapEnabled}
                aria-label={label}
                aria-pressed={mapEnabled}
                icon={<MdMap />}
                onClick={handleToggle}
            />
        </Tooltip>
    );
};
